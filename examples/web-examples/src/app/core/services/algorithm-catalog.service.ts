import { Injectable, inject, signal } from '@angular/core';
import { supabase } from './supabase-client';
import { AuthService } from './auth.service';
import { WasmNlEngineService } from './wasm-nl-engine.service';
import type { Language } from './language.service';
import { runNlAlgorithm } from '../../algorithm/nl-algorithm-runner';
import { BUILTIN_ALGORITHMS, normalizeTagList } from '../data/builtin-algorithms';
import type {
  AlgorithmDifficulty,
  AlgorithmEngineMode,
  AlgorithmFilter,
  AlgorithmRecord,
  AlgorithmStatus,
  AlgorithmSubmissionDraft,
  AlgorithmValidationResult,
  AlgorithmVizKind,
} from '../models/algorithm-catalog.model';

interface DbAlgorithmRow {
  id: string;
  slug: string | null;
  title_en: string;
  title_fa: string;
  description_en: string;
  description_fa: string;
  engine_mode: AlgorithmEngineMode;
  visualization_kind: AlgorithmVizKind;
  source_code: string;
  tags: string[] | null;
  difficulty: AlgorithmDifficulty;
  status: AlgorithmStatus;
  is_builtin: boolean;
  submitted_by: string | null;
  author_name: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

const TABLE_NAME = 'custom_algorithms';
const CACHE_TTL_MS = 60_000;

function mapRow(row: DbAlgorithmRow): AlgorithmRecord {
  return {
    id: row.id,
    slug: row.slug,
    titleEn: row.title_en,
    titleFa: row.title_fa,
    descriptionEn: row.description_en ?? '',
    descriptionFa: row.description_fa ?? '',
    engineMode: row.engine_mode,
    visualizationKind: row.visualization_kind,
    sourceCode: row.source_code,
    tags: Array.isArray(row.tags) ? row.tags : [],
    difficulty: row.difficulty ?? 'beginner',
    status: row.status,
    isBuiltin: Boolean(row.is_builtin),
    submittedBy: row.submitted_by,
    authorName: row.author_name || 'Community',
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    source: 'database',
  };
}

function inferPythonVizKind(code: string): AlgorithmVizKind {
  if (/\{[^}]*:\s*\[[^\]]*\]/.test(code)) {
    return 'graph';
  }
  if (/\.pop\(\s*\)/.test(code) && !/\.pop\(\s*0\s*\)/.test(code)) {
    return 'stack';
  }
  if (/\.pop\(\s*0\s*\)/.test(code)) {
    return 'array2d';
  }
  return 'chart';
}

@Injectable({ providedIn: 'root' })
export class AlgorithmCatalogService {
  private readonly authService = inject(AuthService);
  private readonly wasmNlEngine = inject(WasmNlEngineService);

  public readonly approvedAlgorithms = signal<AlgorithmRecord[]>([...BUILTIN_ALGORITHMS]);
  public readonly isLoadingApproved = signal(false);
  public readonly databaseAvailable = signal(true);

  private lastApprovedFetchAt = 0;
  private pendingApprovedLoad: Promise<AlgorithmRecord[]> | null = null;

  private findLocalAlgorithm(id: string): AlgorithmRecord | null {
    const normalizedSlug = id.startsWith("builtin:") ? id.slice("builtin:".length) : id;
    const match = (item: AlgorithmRecord) =>
      item.id === id ||
      item.slug === id ||
      item.slug === normalizedSlug ||
      (item.slug ? "builtin:" + item.slug === id : false);

    return (
      this.approvedAlgorithms().find(match) ??
      BUILTIN_ALGORITHMS.find(match) ??
      null
    );
  }

  public async loadApproved(forceRefresh = false): Promise<AlgorithmRecord[]> {
    const now = Date.now();
    if (!forceRefresh && this.lastApprovedFetchAt > 0 && now - this.lastApprovedFetchAt < CACHE_TTL_MS) {
      return this.approvedAlgorithms();
    }

    if (!forceRefresh && this.pendingApprovedLoad) {
      return this.pendingApprovedLoad;
    }

    this.isLoadingApproved.set(true);
    const task = (async (): Promise<AlgorithmRecord[]> => {
      try {
        const queryPromise = supabase
          .from(TABLE_NAME)
          .select("*")
          .eq("status", "approved")
          .order("is_builtin", { ascending: false })
          .order("created_at", { ascending: false });

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Supabase catalog request timed out")), 4000),
        );

        const { data, error } = await Promise.race([queryPromise, timeoutPromise]);

        if (error) {
          this.databaseAvailable.set(false);
          this.approvedAlgorithms.set([...BUILTIN_ALGORITHMS]);
          this.lastApprovedFetchAt = Date.now() - CACHE_TTL_MS + 15_000;
          return this.approvedAlgorithms();
        }

        this.databaseAvailable.set(true);
        const dbRecords = ((data ?? []) as DbAlgorithmRow[]).map(mapRow);
        const dbSlugs = new Set(dbRecords.map((r) => r.slug).filter((s): s is string => Boolean(s)));

        const fallbackBuiltins = BUILTIN_ALGORITHMS.filter(
          (item) => !item.slug || !dbSlugs.has(item.slug),
        );

        const merged = [...dbRecords, ...fallbackBuiltins];
        this.approvedAlgorithms.set(merged);
        this.lastApprovedFetchAt = Date.now();
        return merged;
      } catch {
        this.databaseAvailable.set(false);
        this.approvedAlgorithms.set([...BUILTIN_ALGORITHMS]);
        this.lastApprovedFetchAt = Date.now() - CACHE_TTL_MS + 15_000;
        return this.approvedAlgorithms();
      } finally {
        this.isLoadingApproved.set(false);
        this.pendingApprovedLoad = null;
      }
    })();

    this.pendingApprovedLoad = task;
    return task;
  }

  public filterApproved(filter: AlgorithmFilter): AlgorithmRecord[] {
    const query = (filter.search ?? '').trim().toLowerCase();
    const tag = filter.tag?.trim().toLowerCase() ?? null;

    return this.approvedAlgorithms().filter((item) => {
      if (filter.engineMode && filter.engineMode !== 'all' && item.engineMode !== filter.engineMode) {
        return false;
      }
      if (filter.difficulty && filter.difficulty !== 'all' && item.difficulty !== filter.difficulty) {
        return false;
      }
      if (tag && !item.tags.includes(tag)) {
        return false;
      }
      if (query) {
        const haystack = [
          item.titleEn,
          item.titleFa,
          item.descriptionEn,
          item.descriptionFa,
          item.authorName,
          ...item.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }

  public async validateSource(
    engineMode: AlgorithmEngineMode,
    sourceCode: string,
    language: Language = 'en',
  ): Promise<AlgorithmValidationResult> {
    const trimmed = sourceCode.trim();
    if (!trimmed) {
      return {
        valid: false,
        visualizationKind: 'chart',
        error: language === 'fa' ? 'کد الگوریتم نمی‌تواند خالی باشد.' : 'Algorithm code cannot be empty.',
        line: null,
      };
    }

    if (trimmed.length > 16_000) {
      return {
        valid: false,
        visualizationKind: 'chart',
        error: language === 'fa' ? 'حجم کد بیش از حد مجاز (۱۶ کیلوبایت) است.' : 'Code exceeds the 16 KB limit.',
        line: null,
      };
    }

    if (engineMode === 'nl') {
      const run = await runNlAlgorithm(this.wasmNlEngine, sourceCode, language);
      if (run.error) {
        return {
          valid: false,
          visualizationKind: 'chart',
          error: run.error.message,
          line: run.error.line,
        };
      }

      const vizKind: AlgorithmVizKind = run.visualizationKind;

      return {
        valid: true,
        visualizationKind: vizKind,
        error: null,
        line: null,
      };
    }

    return {
      valid: true,
      visualizationKind: inferPythonVizKind(trimmed),
      error: null,
      line: null,
    };
  }

  public async submitAlgorithm(
    draft: AlgorithmSubmissionDraft,
    language: Language = 'en',
  ): Promise<{ record: AlgorithmRecord | null; error: string | null }> {
    const user = this.authService.currentUser();
    if (!user) {
      return {
        record: null,
        error:
          language === 'fa'
            ? 'برای ارسال الگوریتم ابتدا وارد حساب کاربری خود شوید.'
            : 'Please sign in before submitting an algorithm.',
      };
    }

    const titleEn = draft.titleEn.trim();
    const titleFa = draft.titleFa.trim() || titleEn;
    if (titleEn.length < 2) {
      return {
        record: null,
        error:
          language === 'fa'
            ? 'عنوان انگلیسی حداقل باید ۲ کاراکتر باشد.'
            : 'English title must be at least 2 characters.',
      };
    }

    const validation = await this.validateSource(draft.engineMode, draft.sourceCode, language);
    if (!validation.valid) {
      return {
        record: null,
        error:
          validation.line !== null
            ? `${language === 'fa' ? 'خط' : 'Line'} ${validation.line}: ${validation.error}`
            : validation.error,
      };
    }

    const tags = normalizeTagList(draft.tags);
    const shouldAutoApprove = Boolean(draft.autoApprove && user.isAdmin);
    const nowIso = new Date().toISOString();

    const payload = {
      title_en: titleEn,
      title_fa: titleFa,
      description_en: draft.descriptionEn.trim(),
      description_fa: draft.descriptionFa.trim(),
      engine_mode: draft.engineMode,
      visualization_kind: validation.visualizationKind,
      source_code: draft.sourceCode.replace(/\r\n/g, '\n'),
      tags,
      difficulty: draft.difficulty,
      status: shouldAutoApprove ? ('approved' as const) : ('pending' as const),
      is_builtin: false,
      submitted_by: user.id,
      author_name: user.fullName || user.email || 'User',
      reviewed_by: shouldAutoApprove ? user.id : null,
      reviewed_at: shouldAutoApprove ? nowIso : null,
    };

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      return { record: null, error: error.message };
    }

    const mapped = mapRow(data as DbAlgorithmRow);
    if (shouldAutoApprove) {
      this.invalidateCache();
      await this.loadApproved(true);
    }
    return { record: mapped, error: null };
  }

  public async listMySubmissions(): Promise<{ records: AlgorithmRecord[]; error: string | null }> {
    const user = this.authService.currentUser();
    if (!user) {
      return { records: [], error: null };
    }

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select('*')
      .eq('submitted_by', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return { records: [], error: error.message };
    }

    return {
      records: ((data ?? []) as DbAlgorithmRow[]).map(mapRow),
      error: null,
    };
  }

  public async listForAdmin(
    status: AlgorithmStatus | 'all' = 'all',
  ): Promise<{ records: AlgorithmRecord[]; error: string | null }> {
    let query = supabase
      .from(TABLE_NAME)
      .select('*')
      .order('created_at', { ascending: false });

    if (status !== 'all') {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) {
      return { records: [], error: error.message };
    }

    return {
      records: ((data ?? []) as DbAlgorithmRow[]).map(mapRow),
      error: null,
    };
  }

  public async reviewAlgorithm(
    id: string,
    decision: 'approved' | 'rejected',
    reviewNote = '',
  ): Promise<{ record: AlgorithmRecord | null; error: string | null }> {
    const user = this.authService.currentUser();
    if (!user?.isAdmin) {
      return { record: null, error: 'Admin privileges required.' };
    }

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .update({
        status: decision,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        review_note: reviewNote.trim() || null,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      return { record: null, error: error.message };
    }

    this.invalidateCache();
    await this.loadApproved(true);
    return { record: mapRow(data as DbAlgorithmRow), error: null };
  }

  public async deleteAlgorithm(id: string): Promise<{ error: string | null }> {
    const { error } = await supabase.from(TABLE_NAME).delete().eq('id', id);
    if (error) {
      return { error: error.message };
    }
    this.invalidateCache();
    await this.loadApproved(true);
    return { error: null };
  }

  public async seedBuiltinsToDatabase(): Promise<{ inserted: number; error: string | null }> {
    const user = this.authService.currentUser();
    if (!user?.isAdmin) {
      return { inserted: 0, error: 'Admin privileges required.' };
    }

    const nowIso = new Date().toISOString();
    const rows = BUILTIN_ALGORITHMS.map((item) => ({
      slug: item.slug,
      title_en: item.titleEn,
      title_fa: item.titleFa,
      description_en: item.descriptionEn,
      description_fa: item.descriptionFa,
      engine_mode: item.engineMode,
      visualization_kind: item.visualizationKind,
      source_code: item.sourceCode,
      tags: item.tags,
      difficulty: item.difficulty,
      status: 'approved' as const,
      is_builtin: true,
      submitted_by: user.id,
      author_name: item.authorName,
      reviewed_by: user.id,
      reviewed_at: nowIso,
    }));

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .upsert(rows, { onConflict: 'slug', ignoreDuplicates: true })
      .select('id');

    if (error) {
      return { inserted: 0, error: error.message };
    }

    this.invalidateCache();
    await this.loadApproved(true);
    return { inserted: data?.length ?? 0, error: null };
  }

  public exportAsTextBundle(records: AlgorithmRecord[]): string {
    return records
      .map((r) => {
        const header = [
          `# ${r.titleEn} / ${r.titleFa}`,
          `# slug: ${r.slug ?? r.id}`,
          `# engine: ${r.engineMode} | viz: ${r.visualizationKind} | difficulty: ${r.difficulty} | status: ${r.status}`,
          `# tags: ${r.tags.join(', ')}`,
          `# author: ${r.authorName}`,
        ].join('\n');
        return `${header}\n\n${r.sourceCode.trim()}\n`;
      })
      .join('\n' + '='.repeat(72) + '\n\n');
  }

  public async getAlgorithmById(id: string): Promise<AlgorithmRecord | null> {
    const immediate = this.findLocalAlgorithm(id);
    if (immediate) {
      return immediate;
    }

    if (id.startsWith("builtin:")) {
      return null;
    }

    await this.loadApproved();
    const fromApproved = this.findLocalAlgorithm(id);
    if (fromApproved) {
      return fromApproved;
    }

    try {
      const { data, error } = await supabase
        .from(TABLE_NAME)
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error || !data) {
        return null;
      }
      return mapRow(data as DbAlgorithmRow);
    } catch {
      return null;
    }
  }

  public invalidateCache(): void {
    this.lastApprovedFetchAt = 0;
  }
}