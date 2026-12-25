import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import type { Animation, RendererMetadata } from '@algorithm-visualizer/typescript-angular-renderer';
import { FramerEngine } from '@algorithm-visualizer/typescript-framer';

import { AlgoHeader } from '../../layout/header/header';
import { AlgoButton } from '../../design-system/button/button';
import { ThemeService } from '../../core/services/theme.service';
import { LanguageService } from '../../core/services/language.service';
import { WasmNlEngineService } from '../../core/services/wasm-nl-engine.service';
import { AuthService } from '../../core/services/auth.service';
import { AlgorithmCatalogService } from '../../core/services/algorithm-catalog.service';
import { ALGORITHM_TAGS, getTagLabel } from '../../core/data/builtin-algorithms';
import type {
  AlgorithmDifficulty,
  AlgorithmRecord,
} from '../../core/models/algorithm-catalog.model';
import type { NlValue } from '../../core/models/nl-engine.model';
import { translate } from '../../core/i18n/translations';
import { TranslatePipe } from '../../core/i18n/translate.pipe';
import type { BreadcrumbItem } from '../../layout/header/header-breadcrumb.type';

import { VisualizationArea } from '../practice/components/visualization-area/visualization-area';
import { NavigationControls } from '../practice/components/navigation-controls/navigation-controls';
import { VisualizationLegend } from '../practice/components/visualization-legend/visualization-legend';
import type { LegendItem } from '../practice/components/visualization-legend/visualization-legend.types';

import {
  ARRAY2D_METADATA_ENTRY,
  CHART_METADATA_ENTRY,
  GRAPH_METADATA_ENTRY,
  runCustomArrayAlgorithm,
  type CustomRunError,
  type CustomRunResult,
  type PythonExecutionFrame,
  type VisualizationKind,
} from '../../algorithm/custom-algorithm-runner';
import { runNlAlgorithm, type NlStackSnapshot } from '../../algorithm/nl-algorithm-runner';

import { basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';

type EngineMode = 'nl' | 'python';

const PYTHON_STARTER_CODE = `arr = [42, 17, 31, 8, 25, 14, 39, 5]

for i in range(len(arr) - 1):
    for j in range(len(arr) - i - 1):
        if arr[j] > arr[j + 1]:
            arr[j], arr[j + 1] = arr[j + 1], arr[j]
`;

const NL_STARTER_CODE = `arr = [42, 17, 31, 8, 25, 14, 39, 5]

for i = 0 to len(arr) - 2:
    for j = 0 to len(arr) - 2 - i:
        if arr[j] > arr[j + 1]:
            swap arr[j], arr[j + 1]
`;

const PLAYBACK_INTERVAL_MS = 550;

const setActiveLineEffect = StateEffect.define<DecorationSet>();

const activeLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,

  update(value, transaction) {
    let next = value.map(transaction.changes);

    for (const effect of transaction.effects) {
      if (effect.is(setActiveLineEffect)) {
        next = effect.value;
      }
    }

    return next;
  },

  provide: (field) => EditorView.decorations.from(field),
});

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
    padding: '14px 0',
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
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--color-viz-active) 12%, transparent)',
    color: 'var(--color-text-primary)',
  },
  '.cm-active-python-line': {
    backgroundColor: 'color-mix(in srgb, var(--color-viz-active) 18%, transparent)',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--color-viz-active) 28%, transparent) !important',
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
  selector: 'algo-custom-algorithm-page',
  imports: [
    FormsModule,
    KeyValuePipe,
    AlgoHeader,
    AlgoButton,
    VisualizationArea,
    NavigationControls,
    VisualizationLegend,
    TranslatePipe,
  ],
  templateUrl: './custom-algorithm.page.html',
  styleUrl: './custom-algorithm.page.scss',
})
export class CustomAlgorithmPage implements AfterViewInit, OnDestroy {
  @ViewChild('pythonEditorHost', { static: true })
  private readonly pythonEditorHost!: ElementRef<HTMLDivElement>;

  private editorView: EditorView | null = null;
  private playbackIntervalId: ReturnType<typeof setInterval> | null = null;
  private suppressEditorChange = false;
  private routeQuerySub: Subscription | null = null;
  protected draftBannerTag: string | null = null;
  protected isDraftBannerVisible = false;

  private readonly drafts: Record<EngineMode, string> = {
    nl: NL_STARTER_CODE,
    python: PYTHON_STARTER_CODE,
  };

  protected readonly allTagDefs = ALGORITHM_TAGS;

  protected engineMode: EngineMode = 'nl';
  protected code = NL_STARTER_CODE;

  // Library & tags state
  protected selectedTag: string | null = null;
  protected selectedCatalogId = '';

  // Submission modal state
  protected showSubmitModal = false;
  protected submitTitleEn = '';
  protected submitTitleFa = '';
  protected submitDescEn = '';
  protected submitDescFa = '';
  protected submitDifficulty: AlgorithmDifficulty = 'beginner';
  protected submitSelectedTags: string[] = [];
  protected submitExtraTags = '';
  protected submitAutoApprove = false;
  protected isSubmittingAlgo = false;
  protected submitError: string | null = null;
  protected submitSuccess: string | null = null;

  protected executionFrames: PythonExecutionFrame[] = [];
  protected currentVariables: Record<string, unknown> = {};
  protected activeLineNumber: number | null = null;
  protected nlOutput: string[] = [];
  protected nlReturnValue: NlValue | null = null;

  protected animation: Animation | null = null;
  protected rendererMetadata: RendererMetadata | null = null;
  protected visualizationKind: VisualizationKind = 'chart';
  protected hasSecondaryPanels = false;
  protected stackSnapshots: NlStackSnapshot[] | null = null;
  protected currentStackSnapshot: NlStackSnapshot | null = null;
  protected hasStackOutput = false;
  protected frameIndex = 0;
  protected totalSteps = 0;
  protected isPlaying = false;
  protected isRunning = false;

  protected runError: CustomRunError | null = null;
  protected hasRunSuccessfully = false;

  public constructor(
    protected readonly themeService: ThemeService,
    protected readonly languageService: LanguageService,
    protected readonly authService: AuthService,
    protected readonly algorithmCatalog: AlgorithmCatalogService,
    private readonly wasmNlEngine: WasmNlEngineService,
    private readonly route: ActivatedRoute,
    private readonly changeDetectorRef: ChangeDetectorRef,
  ) {}

  public ngAfterViewInit(): void {
    this.createPythonEditor();
    void this.algorithmCatalog.loadApproved().then(() => {
      this.changeDetectorRef.markForCheck();
    });
    this.routeQuerySub = this.route.queryParamMap.subscribe((params) => {
      const id = params.get("id");
      const draft = params.get("draft");
      const tag = params.get("tag");
      if (id) {
        void this.loadAlgorithmById(id);
      } else if (draft === "1") {
        this.prepareDraftForTag(tag);
      }
    });
  }

  public ngOnDestroy(): void {
    this.routeQuerySub?.unsubscribe();
    this.routeQuerySub = null;
    this.stopPlayback();
    this.editorView?.destroy();
    this.editorView = null;
  }

  protected get breadcrumbs(): BreadcrumbItem[] {
    const language = this.languageService.currentLanguage();
    return [
      { label: translate('practice.breadcrumb.home', language), route: '/' },
      { label: translate('customAlgorithm.breadcrumb.custom', language), route: '' },
    ];
  }

  protected get isFa(): boolean {
    return this.languageService.currentLanguage() === 'fa';
  }

  protected get activeEngineName(): string {
    return this.engineMode === 'nl' ? 'NL Engine' : 'Python';
  }

  protected get editorLabel(): string {
    if (this.engineMode === 'nl') {
      return this.isFa ? 'کد NL Engine' : 'NL Engine code';
    }
    return translate('customAlgorithm.editor.label', this.languageService.currentLanguage());
  }

  protected get variablesLabel(): string {
    return this.isFa ? 'متغیرها' : 'Variables';
  }

  protected get outputLabel(): string {
    return this.isFa ? 'خروجی' : 'Output';
  }

  protected get executionLabel(): string {
    return this.isFa
      ? `اجرای ${this.activeEngineName}`
      : `${this.activeEngineName} execution`;
  }

  protected get lineLabel(): string {
    return this.isFa ? 'خط فعال' : 'Active line';
  }

  protected get readyLabel(): string {
    return this.isFa
      ? `کد ${this.activeEngineName} را اجرا کنید.`
      : `Run the ${this.activeEngineName} code to start.`;
  }

  protected get loadingLabel(): string {
    return this.isFa
      ? `در حال اجرای ${this.activeEngineName}...`
      : `Running ${this.activeEngineName}...`;
  }

  protected get emptyVariablesLabel(): string {
    return this.isFa ? 'هنوز متغیری برای نمایش وجود ندارد.' : 'No variables to display yet.';
  }

  protected get emptyStackLabel(): string {
    return this.isFa ? 'پشته خالی است' : 'Stack is empty';
  }

  protected get stackSizeLabel(): string {
    return this.isFa ? 'تعداد' : 'Size';
  }

  protected get availableTagsForEngine(): string[] {
    const items = this.algorithmCatalog.filterApproved({ engineMode: this.engineMode });
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const item of items) {
      for (const tag of item.tags) {
        if (!seen.has(tag)) {
          seen.add(tag);
          tags.push(tag);
        }
      }
    }
    return tags;
  }

  protected get filteredCatalogAlgorithms(): AlgorithmRecord[] {
    return this.algorithmCatalog.filterApproved({
      engineMode: this.engineMode,
      tag: this.selectedTag,
    });
  }

  protected get activePopEvents(): Array<{ id: number; label: string }> {
    if (this.currentStackSnapshot?.op === 'pop' && this.currentStackSnapshot.poppedLabel) {
      return [
        {
          id: this.currentStackSnapshot.opId,
          label: this.currentStackSnapshot.poppedLabel,
        },
      ];
    }
    return [];
  }

  protected get activePushEvents(): Array<{ id: number; label: string }> {
    if (this.currentStackSnapshot?.op === 'push' && this.currentStackSnapshot.opLabel) {
      return [
        {
          id: this.currentStackSnapshot.opId,
          label: this.currentStackSnapshot.opLabel,
        },
      ];
    }
    return [];
  }

  protected get primaryIncludeTypes(): string[] {
    if (this.visualizationKind === 'graph') {
      return ['Graph'];
    }
    if (this.visualizationKind === 'chart') {
      return ['Chart'];
    }
    return ['Array2D'];
  }

  protected get secondaryIncludeTypes(): string[] | null {
    if (!this.hasSecondaryPanels) {
      return null;
    }
    if (this.visualizationKind === 'graph') {
      return ['Array2D', 'Chart'];
    }
    if (this.visualizationKind === 'chart') {
      return ['Array2D'];
    }
    return null;
  }

  protected get legendItems(): LegendItem[] {
    const language = this.languageService.currentLanguage();
    if (this.stackSnapshots !== null) {
      return [
        { label: this.isFa ? 'در پشته' : 'In Stack', colorToken: 'viz-default' },
        { label: this.isFa ? 'Push / رأس پشته' : 'Push / Top', colorToken: 'viz-active' },
        { label: this.isFa ? 'Pop / خروج' : 'Pop / Return', colorToken: 'viz-swapping' },
        { label: this.isFa ? 'خروجی' : 'Output', colorToken: 'viz-sorted' },
      ];
    }
    if (this.visualizationKind === 'graph') {
      return [
        { label: this.isFa ? 'بازدیدنشده' : 'Unvisited', colorToken: 'viz-default' },
        { label: this.isFa ? 'در صف / پشته' : 'Frontier', colorToken: 'viz-active' },
        { label: this.isFa ? 'گره جاری' : 'Current', colorToken: 'viz-comparing' },
        { label: this.isFa ? 'بازدیدشده' : 'Visited', colorToken: 'viz-explored' },
        { label: this.isFa ? 'تکمیل‌شده' : 'Processed', colorToken: 'viz-sorted' },
      ];
    }
    return [
      { label: translate('customAlgorithm.legend.default', language), colorToken: 'viz-default' },
      { label: translate('customAlgorithm.legend.active', language), colorToken: 'viz-active' },
      { label: translate('customAlgorithm.legend.swap', language), colorToken: 'viz-swapping' },
      { label: translate('customAlgorithm.legend.sorted', language), colorToken: 'viz-sorted' },
    ];
  }

  protected tagLabel(tagId: string): string {
    return getTagLabel(tagId, this.languageService.currentLanguage());
  }

  protected algorithmTitle(record: AlgorithmRecord): string {
    return this.isFa ? record.titleFa || record.titleEn : record.titleEn;
  }

  protected selectTag(tag: string | null): void {
    this.selectedTag = this.selectedTag === tag ? null : tag;
    this.selectedCatalogId = '';
  }

  protected onSelectCatalogAlgorithm(recordId: string): void {
    this.selectedCatalogId = recordId;
    if (!recordId) {
      return;
    }

    const record = this.algorithmCatalog
      .approvedAlgorithms()
      .find((item) => item.id === recordId);
    if (!record) {
      return;
    }

    if (record.engineMode !== this.engineMode) {
      this.drafts[this.engineMode] = this.code;
      this.engineMode = record.engineMode;
    }

    this.code = record.sourceCode;
    this.drafts[this.engineMode] = this.code;
    this.replaceEditorContent(this.code);
    this.resetRunState();
  }

  protected openSubmitModal(): void {
    this.showSubmitModal = true;
    this.submitError = null;
    this.submitSuccess = null;
    this.submitAutoApprove = Boolean(this.authService.currentUser()?.isAdmin);
  }

  protected closeSubmitModal(): void {
    this.showSubmitModal = false;
  }

  protected toggleSubmitTag(tagId: string): void {
    if (this.submitSelectedTags.includes(tagId)) {
      this.submitSelectedTags = this.submitSelectedTags.filter((t) => t !== tagId);
    } else {
      this.submitSelectedTags = [...this.submitSelectedTags, tagId];
    }
  }

  protected async onSubmitAlgorithm(): Promise<void> {
    if (this.isSubmittingAlgo) {
      return;
    }

    this.isSubmittingAlgo = true;
    this.submitError = null;
    this.submitSuccess = null;

    const extra = this.submitExtraTags
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const language = this.languageService.currentLanguage();
    const { record, error } = await this.algorithmCatalog.submitAlgorithm(
      {
        titleEn: this.submitTitleEn,
        titleFa: this.submitTitleFa,
        descriptionEn: this.submitDescEn,
        descriptionFa: this.submitDescFa,
        engineMode: this.engineMode,
        sourceCode: this.code,
        tags: [...this.submitSelectedTags, ...extra],
        difficulty: this.submitDifficulty,
        autoApprove: this.submitAutoApprove,
      },
      language,
    );

    this.isSubmittingAlgo = false;

    if (error || !record) {
      this.submitError = error ?? (this.isFa ? 'ارسال الگوریتم ناموفق بود.' : 'Submission failed.');
      this.changeDetectorRef.markForCheck();
      return;
    }

    this.submitSuccess =
      record.status === 'approved'
        ? this.isFa
          ? 'الگوریتم با موفقیت تایید و به کتابخانه اضافه شد.'
          : 'Algorithm approved and published to the library.'
        : this.isFa
          ? 'الگوریتم با موفقیت ارسال شد و پس از تایید ادمین در کتابخانه نمایش داده می‌شود.'
          : 'Algorithm submitted! It will appear in the library once approved by an admin.';

    this.submitTitleEn = '';
    this.submitTitleFa = '';
    this.submitDescEn = '';
    this.submitDescFa = '';
    this.submitSelectedTags = [];
    this.submitExtraTags = '';
    this.changeDetectorRef.markForCheck();
  }

  protected switchEngine(mode: EngineMode): void {
    if (this.engineMode === mode) {
      return;
    }

    this.drafts[this.engineMode] = this.code;
    this.engineMode = mode;
    this.code = this.drafts[mode];
    this.selectedTag = null;
    this.selectedCatalogId = '';
    this.replaceEditorContent(this.code);
    this.resetRunState();
  }

  protected onCodeChanged(): void {
    if (this.suppressEditorChange) {
      return;
    }

    if (!this.editorView) {
      return;
    }

    this.code = this.editorView.state.doc.toString();
    this.drafts[this.engineMode] = this.code;
    this.resetRunState();
  }

  protected async onRunClick(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    this.stopPlayback();
    this.isPlaying = false;
    this.isRunning = true;
    this.runError = null;
    this.hasRunSuccessfully = false;
    this.executionFrames = [];
    this.currentVariables = {};
    this.activeLineNumber = null;
    this.nlOutput = [];
    this.nlReturnValue = null;
    this.animation = null;
    this.rendererMetadata = null;
    this.visualizationKind = 'chart';
    this.hasSecondaryPanels = false;
    this.stackSnapshots = null;
    this.currentStackSnapshot = null;
    this.hasStackOutput = false;
    this.totalSteps = 0;
    this.frameIndex = 0;

    const language = this.languageService.currentLanguage();

    try {
      let result: CustomRunResult;

      if (this.engineMode === 'nl') {
        const nlResult = await runNlAlgorithm(this.wasmNlEngine, this.code, language);
        this.nlOutput = nlResult.output;
        this.nlReturnValue = nlResult.returnValue;
        this.hasSecondaryPanels = nlResult.hasSecondaryPanels;
        this.stackSnapshots = nlResult.stackSnapshots;
        this.hasStackOutput = nlResult.output.length > 0;
        result = nlResult;
      } else {
        result = await runCustomArrayAlgorithm(this.code, language);
        this.nlOutput = result.output ?? [];
        this.nlReturnValue = null;
        this.hasSecondaryPanels = result.hasSecondaryPanels ?? false;
        this.stackSnapshots = result.stackSnapshots ?? null;
        this.hasStackOutput = (result.output?.length ?? 0) > 0;
      }

      if (result.error || !result.recording) {
        this.isRunning = false;
        this.runError = result.error ?? {
          message: this.isFa
            ? `اجرای ${this.activeEngineName} ناموفق بود.`
            : `${this.activeEngineName} execution failed.`,
          line: null,
        };
        this.changeDetectorRef.markForCheck();
        return;
      }

      this.runError = null;
      this.visualizationKind = result.visualizationKind;
      this.executionFrames = result.execution;
      this.hasRunSuccessfully = true;
      this.animation = new FramerEngine().getAnimation(result.recording);
      this.totalSteps = Math.min(this.animation.length, this.executionFrames.length);
      this.rendererMetadata = {
        documentName: translate('customAlgorithm.title', language),
        objectMetaData: [
          CHART_METADATA_ENTRY,
          ARRAY2D_METADATA_ENTRY,
          GRAPH_METADATA_ENTRY,
        ],
      };

      this.isRunning = false;
      this.stepTo(0);

      if (this.totalSteps > 1) {
        this.isPlaying = true;
        this.startPlayback();
      }

      this.changeDetectorRef.markForCheck();
    } catch (error) {
      this.isRunning = false;
      this.runError = {
        message:
          error instanceof Error
            ? error.message
            : this.isFa
              ? `خطای ناشناخته هنگام اجرای ${this.activeEngineName} رخ داد.`
              : `An unknown error occurred while running ${this.activeEngineName}.`,
        line: null,
      };
      this.changeDetectorRef.markForCheck();
    }
  }

  protected onPrevious(): void {
    this.stepTo(this.frameIndex - 1);
  }

  protected onNext(): void {
    this.stepTo(this.frameIndex + 1);
  }

  protected onPlayToggle(): void {
    if (this.totalSteps <= 1) {
      return;
    }

    this.isPlaying = !this.isPlaying;

    if (this.isPlaying) {
      this.startPlayback();
    } else {
      this.stopPlayback();
    }
  }

  protected onAgain(): void {
    if (this.totalSteps <= 1) {
      return;
    }

    this.stopPlayback();
    this.stepTo(0);
    this.isPlaying = true;
    this.startPlayback();
  }

  protected formatVariable(value: unknown): string {
    if (typeof value === 'string') {
      return value;
    }

    if (typeof value === 'undefined') {
      return 'undefined';
    }

    try {
      const json = JSON.stringify(value);
      return json ?? String(value);
    } catch {
      return String(value);
    }
  }

  private async loadAlgorithmById(id: string): Promise<void> {
    const record = await this.algorithmCatalog.getAlgorithmById(id);
    if (!record) {
      return;
    }
    this.isDraftBannerVisible = false;
    this.draftBannerTag = null;
    if (record.engineMode !== this.engineMode) {
      this.drafts[this.engineMode] = this.code;
      this.engineMode = record.engineMode;
    }
    this.selectedCatalogId = record.id;
    this.code = record.sourceCode;
    this.drafts[this.engineMode] = this.code;
    this.replaceEditorContent(this.code);
    this.resetRunState();
    this.changeDetectorRef.markForCheck();
    await this.onRunClick();
  }

  private prepareDraftForTag(tag: string | null): void {
    this.isDraftBannerVisible = true;
    this.draftBannerTag = tag;
    this.submitSelectedTags = tag ? [tag] : [];
    this.selectedCatalogId = "";
    const starterByTag: Record<string, string> = {
      graph: "graph = {0: [1, 2], 1: [3], 2: [3], 3: []}" + String.fromCharCode(10) + "visited = {0: true}" + String.fromCharCode(10) + "q = [0]" + String.fromCharCode(10) + "order = []" + String.fromCharCode(10) + String.fromCharCode(10) + "while len(q) > 0:" + String.fromCharCode(10) + "    u = pop_front q" + String.fromCharCode(10) + "    push u to order" + String.fromCharCode(10) + "    for v in graph[u]:" + String.fromCharCode(10) + "        if v not in visited:" + String.fromCharCode(10) + "            visited[v] = true" + String.fromCharCode(10) + "            push v to q" + String.fromCharCode(10),
      searching: "arr = [4, 11, 19, 27, 35, 48]" + String.fromCharCode(10) + "target = 27" + String.fromCharCode(10) + "found = -1" + String.fromCharCode(10) + String.fromCharCode(10) + "for i = 0 to len(arr) - 1:" + String.fromCharCode(10) + "    if arr[i] == target:" + String.fromCharCode(10) + "        found = i" + String.fromCharCode(10) + "        break" + String.fromCharCode(10) + "print found" + String.fromCharCode(10),
      sorting: NL_STARTER_CODE,
    };
    if (this.engineMode !== "nl") {
      this.engineMode = "nl";
    }
    this.code = (tag && starterByTag[tag]) ? starterByTag[tag] : NL_STARTER_CODE;
    this.drafts.nl = this.code;
    this.replaceEditorContent(this.code);
    this.resetRunState();
    this.changeDetectorRef.markForCheck();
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

  private createPythonEditor(): void {
    if (!this.pythonEditorHost?.nativeElement) {
      return;
    }

    this.editorView = new EditorView({
      parent: this.pythonEditorHost.nativeElement,
      state: EditorState.create({
        doc: this.code,
        extensions: [
          basicSetup,
          python(),
          syntaxHighlighting(EDITOR_HIGHLIGHT_STYLE),
          activeLineField,
          EDITOR_THEME,
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !this.suppressEditorChange) {
              this.code = update.state.doc.toString();
              this.drafts[this.engineMode] = this.code;
              this.resetRunState();
            }
          }),
        ],
      }),
    });
  }

  private setActiveEditorLine(lineNumber: number | null): void {
    if (!this.editorView) {
      return;
    }

    if (
      lineNumber === null ||
      lineNumber < 1 ||
      lineNumber > this.editorView.state.doc.lines
    ) {
      this.editorView.dispatch({
        effects: setActiveLineEffect.of(Decoration.none),
      });
      return;
    }

    const line = this.editorView.state.doc.line(lineNumber);
    const decoration = Decoration.set([
      Decoration.line({ class: 'cm-active-python-line' }).range(line.from),
    ]);

    this.editorView.dispatch({
      effects: setActiveLineEffect.of(decoration),
      scrollIntoView: true,
    });
  }

  private resetRunState(): void {
    this.stopPlayback();
    this.isPlaying = false;
    this.isRunning = false;
    this.runError = null;
    this.hasRunSuccessfully = false;
    this.animation = null;
    this.rendererMetadata = null;
    this.visualizationKind = 'chart';
    this.hasSecondaryPanels = false;
    this.stackSnapshots = null;
    this.currentStackSnapshot = null;
    this.hasStackOutput = false;
    this.executionFrames = [];
    this.currentVariables = {};
    this.nlOutput = [];
    this.nlReturnValue = null;
    this.totalSteps = 0;
    this.frameIndex = 0;
    this.activeLineNumber = null;
    this.setActiveEditorLine(null);
  }

  private stepTo(index: number): void {
    if (this.totalSteps === 0 || this.executionFrames.length === 0) {
      return;
    }

    const clamped = Math.max(0, Math.min(index, this.totalSteps - 1));
    this.frameIndex = clamped;

    const frame = this.executionFrames[clamped];
    if (!frame) {
      return;
    }

    this.activeLineNumber = frame.line;
    this.currentVariables = frame.variables;
    this.currentStackSnapshot = this.stackSnapshots?.[clamped] ?? null;
    this.setActiveEditorLine(frame.line);
    this.changeDetectorRef.markForCheck();
  }

  private startPlayback(): void {
    this.stopPlayback();

    this.playbackIntervalId = setInterval(() => {
      if (this.frameIndex >= this.totalSteps - 1) {
        this.stopPlayback();
        this.isPlaying = false;
        this.changeDetectorRef.markForCheck();
        return;
      }

      this.stepTo(this.frameIndex + 1);
    }, PLAYBACK_INTERVAL_MS);
  }

  private stopPlayback(): void {
    if (this.playbackIntervalId !== null) {
      clearInterval(this.playbackIntervalId);
      this.playbackIntervalId = null;
    }
  }
}