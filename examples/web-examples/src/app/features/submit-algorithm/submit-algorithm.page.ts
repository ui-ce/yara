import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  effect,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';

import { AlgoHeader } from '../../layout/header/header';
import { AlgoButton } from '../../design-system/button/button';
import { ThemeService } from '../../core/services/theme.service';
import { LanguageService } from '../../core/services/language.service';
import { AuthService } from '../../core/services/auth.service';
import { AlgorithmCatalogService } from '../../core/services/algorithm-catalog.service';
import { ALGORITHM_TAGS, getTagLabel } from '../../core/data/builtin-algorithms';
import { translate } from '../../core/i18n/translations';
import type { BreadcrumbItem } from '../../layout/header/header-breadcrumb.type';
import type {
  AlgorithmDifficulty,
  AlgorithmEngineMode,
  AlgorithmRecord,
  AlgorithmValidationResult,
} from '../../core/models/algorithm-catalog.model';

import { basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

const NL_STARTERS: Record<string, string> = {
  sorting: `arr = [42, 17, 31, 8, 25, 14]

for i = 0 to len(arr) - 2:
    for j = 0 to len(arr) - 2 - i:
        if arr[j] > arr[j + 1]:
            swap arr[j], arr[j + 1]
`,
  graph: `graph = {0: [1, 2], 1: [3], 2: [3], 3: []}
visited = {0: true}
q = [0]
order = []

while len(q) > 0:
    u = pop_front q
    push u to order
    for v in graph[u]:
        if v not in visited:
            visited[v] = true
            push v to q

print order
`,
  searching: `arr = [4, 11, 19, 27, 35, 48]
target = 27
found = -1

for i = 0 to len(arr) - 1:
    if arr[i] == target:
        found = i
        break

print found
`,
  stack: `stack = []
push 10 to stack
push 25 to stack
push 40 to stack
top_val = pop stack
print top_val
`,
  default: `arr = [12, 5, 19, 3, 14]

for i = 0 to len(arr) - 2:
    if arr[i] > arr[i + 1]:
        swap arr[i], arr[i + 1]
`,
};

const PYTHON_STARTER = `arr = [42, 17, 31, 8, 25, 14]

for i in range(len(arr) - 1):
    for j in range(len(arr) - i - 1):
        if arr[j] > arr[j + 1]:
            arr[j], arr[j + 1] = arr[j + 1], arr[j]
`;

const EDITOR_THEME = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'transparent',
    color: 'var(--color-text-primary)',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: "'Fira Code', 'Consolas', monospace",
  },
  '.cm-content': {
    minHeight: '100%',
    padding: '12px 0',
    caretColor: 'var(--color-text-primary)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--color-surface-container)',
    color: 'var(--color-text-tertiary)',
    border: 'none',
    borderRight: '1px solid var(--color-border-default)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--color-text-primary) 5%, transparent)',
  },
});

const EDITOR_HIGHLIGHT_STYLE = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword],
    color: 'color-mix(in srgb, #5b8def 65%, var(--color-text-primary))',
  },
  {
    tag: [t.number, t.integer, t.float, t.bool, t.null],
    color: 'color-mix(in srgb, #d99326 60%, var(--color-text-primary))',
  },
  {
    tag: [t.string, t.special(t.string)],
    color: 'color-mix(in srgb, #3da86d 60%, var(--color-text-primary))',
  },
  {
    tag: t.comment,
    color: 'var(--color-text-tertiary)',
    fontStyle: 'italic',
  },
  {
    tag: [t.variableName, t.propertyName, t.operator, t.punctuation, t.bracket],
    color: 'var(--color-text-primary)',
  },
]);

@Component({
  selector: 'algo-submit-algorithm-page',
  imports: [FormsModule, DatePipe, RouterLink, AlgoHeader, AlgoButton],
  templateUrl: './submit-algorithm.page.html',
  styleUrl: './submit-algorithm.page.scss',
})
export class SubmitAlgorithmPage implements OnInit, OnDestroy {
  private editorView: EditorView | null = null;
  private editorHostEl: HTMLDivElement | null = null;
  private suppressEditorChange = false;
  private userEditedCode = false;
  private routeQuerySub: Subscription | null = null;

  protected readonly allTagDefs = ALGORITHM_TAGS;
  protected readonly predefinedTagIds = new Set(ALGORITHM_TAGS.map((tag) => tag.id));

  protected engineMode: AlgorithmEngineMode = 'nl';
  protected titleEn = '';
  protected titleFa = '';
  protected descriptionEn = '';
  protected descriptionFa = '';
  protected difficulty: AlgorithmDifficulty = 'beginner';
  protected selectedTags: string[] = [];
  protected extraTags = '';
  protected autoApprove = false;
  protected sourceCode = NL_STARTERS['default'];

  protected initialCategoryTag: string | null = null;
  protected isValidating = false;
  protected validationResult: AlgorithmValidationResult | null = null;

  protected isSubmitting = false;
  protected submitError: string | null = null;
  protected submittedRecord: AlgorithmRecord | null = null;

  protected readonly mySubmissions = signal<AlgorithmRecord[]>([]);
  protected readonly isLoadingSubmissions = signal(false);
  protected deletingId: string | null = null;

  public constructor(
    protected readonly themeService: ThemeService,
    protected readonly languageService: LanguageService,
    protected readonly authService: AuthService,
    private readonly algorithmCatalog: AlgorithmCatalogService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly changeDetectorRef: ChangeDetectorRef,
  ) {
    effect(() => {
      const user = this.authService.currentUser();
      if (!user) {
        this.mySubmissions.set([]);
        this.autoApprove = false;
        return;
      }
      this.autoApprove = Boolean(user.isAdmin);
      void this.refreshMySubmissions();
    });
  }

  @ViewChild('codeEditorHost')
  private set codeEditorHost(ref: ElementRef<HTMLDivElement> | undefined) {
    if (ref?.nativeElement && this.editorHostEl !== ref.nativeElement) {
      this.editorHostEl = ref.nativeElement;
      this.mountEditor(ref.nativeElement);
    } else if (!ref && this.editorView) {
      this.editorView.destroy();
      this.editorView = null;
      this.editorHostEl = null;
    }
  }

  public ngOnInit(): void {
    this.routeQuerySub = this.route.queryParamMap.subscribe((params) => {
      const tag = params.get('tag')?.trim().toLowerCase() || null;
      this.initialCategoryTag = tag;

      if (tag) {
        if (this.predefinedTagIds.has(tag)) {
          if (!this.selectedTags.includes(tag)) {
            this.selectedTags = [tag];
          }
        } else if (!this.extraTags) {
          this.extraTags = tag;
        }
      }

      if (!this.userEditedCode) {
        this.sourceCode =
          this.engineMode === 'nl'
            ? (tag && NL_STARTERS[tag]) || NL_STARTERS['default']
            : PYTHON_STARTER;
        this.replaceEditorContent(this.sourceCode);
      }
    });
  }

  public ngOnDestroy(): void {
    this.routeQuerySub?.unsubscribe();
    this.routeQuerySub = null;
    this.editorView?.destroy();
    this.editorView = null;
  }

  protected get isFa(): boolean {
    return this.languageService.currentLanguage() === 'fa';
  }

  protected get breadcrumbs(): BreadcrumbItem[] {
    const lang = this.languageService.currentLanguage();
    return [
      { label: translate('practice.breadcrumb.home', lang), route: '/' },
      { label: this.isFa ? 'ارسال الگوریتم' : 'Submit Algorithm', route: '' },
    ];
  }

  protected tagLabel(tagId: string): string {
    return getTagLabel(tagId, this.languageService.currentLanguage());
  }

  protected statusLabel(status: AlgorithmRecord['status']): string {
    if (this.isFa) {
      if (status === 'approved') return 'تایید شده';
      if (status === 'rejected') return 'رد شده';
      return 'در انتظار تایید';
    }
    if (status === 'approved') return 'Approved';
    if (status === 'rejected') return 'Rejected';
    return 'Pending Review';
  }

  protected switchEngine(mode: AlgorithmEngineMode): void {
    if (this.engineMode === mode) {
      return;
    }
    this.engineMode = mode;
    this.validationResult = null;
    this.submitError = null;

    if (!this.userEditedCode) {
      this.sourceCode =
        mode === 'nl'
          ? (this.initialCategoryTag && NL_STARTERS[this.initialCategoryTag]) ||
            NL_STARTERS['default']
          : PYTHON_STARTER;
      this.replaceEditorContent(this.sourceCode);
    }
  }

  protected toggleTag(tagId: string): void {
    if (this.selectedTags.includes(tagId)) {
      this.selectedTags = this.selectedTags.filter((t) => t !== tagId);
    } else {
      this.selectedTags = [...this.selectedTags, tagId];
    }
  }

  protected async onValidateClick(): Promise<void> {
    if (this.isValidating) {
      return;
    }

    this.isValidating = true;
    this.validationResult = null;
    this.submitError = null;

    const result = await this.algorithmCatalog.validateSource(
      this.engineMode,
      this.sourceCode,
      this.languageService.currentLanguage(),
    );

    this.isValidating = false;
    this.validationResult = result;
    this.changeDetectorRef.markForCheck();
  }

  protected async onSubmitClick(): Promise<void> {
    if (this.isSubmitting) {
      return;
    }

    this.isSubmitting = true;
    this.submitError = null;
    this.submittedRecord = null;

    const extra = this.extraTags
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const { record, error } = await this.algorithmCatalog.submitAlgorithm(
      {
        titleEn: this.titleEn,
        titleFa: this.titleFa,
        descriptionEn: this.descriptionEn,
        descriptionFa: this.descriptionFa,
        engineMode: this.engineMode,
        sourceCode: this.sourceCode,
        tags: [...this.selectedTags, ...extra],
        difficulty: this.difficulty,
        autoApprove: this.autoApprove,
      },
      this.languageService.currentLanguage(),
    );

    this.isSubmitting = false;

    if (error || !record) {
      this.submitError =
        error ?? (this.isFa ? 'ارسال الگوریتم با خطا مواجه شد.' : 'Algorithm submission failed.');
      this.changeDetectorRef.markForCheck();
      return;
    }

    this.submittedRecord = record;
    this.validationResult = null;
    this.titleEn = '';
    this.titleFa = '';
    this.descriptionEn = '';
    this.descriptionFa = '';
    this.extraTags = '';
    this.userEditedCode = false;

    await this.refreshMySubmissions();
    this.changeDetectorRef.markForCheck();
  }

  protected openInVisualizer(record: AlgorithmRecord): void {
    void this.router.navigate(['/custom-algorithm'], {
      queryParams: { id: record.id },
    });
  }

  protected async deleteSubmission(record: AlgorithmRecord): Promise<void> {
    this.deletingId = record.id;
    const { error } = await this.algorithmCatalog.deleteAlgorithm(record.id);
    this.deletingId = null;

    if (error) {
      this.submitError = error;
    } else {
      await this.refreshMySubmissions();
    }
    this.changeDetectorRef.markForCheck();
  }

  private mountEditor(parent: HTMLDivElement): void {
    this.editorView?.destroy();
    this.editorView = new EditorView({
      parent,
      state: EditorState.create({
        doc: this.sourceCode,
        extensions: [
          basicSetup,
          python(),
          syntaxHighlighting(EDITOR_HIGHLIGHT_STYLE),
          EDITOR_THEME,
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !this.suppressEditorChange) {
              this.sourceCode = update.state.doc.toString();
              this.userEditedCode = true;
              this.validationResult = null;
            }
          }),
        ],
      }),
    });
  }

  private replaceEditorContent(nextCode: string): void {
    if (!this.editorView) {
      return;
    }
    this.suppressEditorChange = true;
    try {
      this.editorView.dispatch({
        changes: {
          from: 0,
          to: this.editorView.state.doc.length,
          insert: nextCode,
        },
      });
    } finally {
      this.suppressEditorChange = false;
    }
  }

  private async refreshMySubmissions(): Promise<void> {
    this.isLoadingSubmissions.set(true);
    try {
      const { records } = await this.algorithmCatalog.listMySubmissions();
      this.mySubmissions.set(records);
    } finally {
      this.isLoadingSubmissions.set(false);
      this.changeDetectorRef.markForCheck();
    }
  }
}