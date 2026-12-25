import * as i0 from '@angular/core';
import { OnDestroy, EventEmitter, OnChanges, AfterViewChecked, SimpleChanges, OnInit, AfterViewInit, ElementRef } from '@angular/core';
import { LayoutOptions } from 'cytoscape';
import * as rxjs from 'rxjs';

declare class WebPlayer implements OnDestroy {
    animationLength: number;
    frameIndex: number;
    frameTime: number;
    frameIndexChange: EventEmitter<number>;
    protected playing: boolean;
    private _timer;
    ngOnDestroy(): void;
    play(): void;
    stop(): void;
    togglePlay(): void;
    next(): void;
    prev(): void;
    first(): void;
    last(): void;
    protected onFrameTimeChanged(frameTime: number): void;
    protected onFrameIndexChanged(frameIndex: number): void;
    static ɵfac: i0.ɵɵFactoryDeclaration<WebPlayer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<WebPlayer, "web-player", never, { "animationLength": { "alias": "animationLength"; "required": false; }; "frameIndex": { "alias": "frameIndex"; "required": false; }; "frameTime": { "alias": "frameTime"; "required": false; }; }, { "frameIndexChange": "frameIndexChange"; }, never, never, true, never>;
}

type Array2dCellState = {
    value: string;
    highlightTags: string[];
};

type Array2dState = {
    name: string;
    values: Array2dCellState[][];
};

type Array2DHighlightTag = {
    tag: string;
    color: string;
};

type Array2DMetaData = {
    defaultColor?: string;
    highlightTags?: Array2DHighlightTag[];
    minHeight?: string;
    cellSize?: string;
};

declare class Array2DRenderer {
    state: Array2dState;
    metadata: Array2DMetaData;
    getMinHeight(): string;
    getDefaultColor(): string;
    getCellSize(): string;
    getCellColors(cell: {
        value: string;
        highlightTags: string[];
    }): string[];
    formatDigits(value: string): string;
    static ɵfac: i0.ɵɵFactoryDeclaration<Array2DRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<Array2DRenderer, "array-2d-renderer", never, { "state": { "alias": "state"; "required": false; }; "metadata": { "alias": "metadata"; "required": false; }; }, {}, never, never, true, never>;
}

declare class Array2DHighlightLayer {
    colors: string[];
    value: string;
    protected formatDigits(value: string): string;
    static ɵfac: i0.ɵɵFactoryDeclaration<Array2DHighlightLayer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<Array2DHighlightLayer, "array-2d-highlight-layer", never, { "colors": { "alias": "colors"; "required": false; }; "value": { "alias": "value"; "required": false; }; }, {}, never, never, true, never>;
}

declare class ChartHighlightLayer {
    colors: string[];
    static ɵfac: i0.ɵɵFactoryDeclaration<ChartHighlightLayer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<ChartHighlightLayer, "chart-highlight-layer", never, { "colors": { "alias": "colors"; "required": false; }; }, {}, never, never, true, never>;
}

type ChartBarState = {
    value: number;
    label: string;
    highlightTags: string[];
};

type ChartState = {
    name: string;
    bars: ChartBarState[];
};

type ChartHighlightTag = {
    tag: string;
    color: string;
};

type ChartMetaData = {
    defaultColor?: string;
    highlightTags?: ChartHighlightTag[];
    barWidth?: string;
    barGap?: string;
    chartHeight?: string;
    showLabel?: boolean;
    showValue?: boolean;
};

declare class ChartRenderer implements OnChanges, AfterViewChecked {
    state: ChartState;
    metadata: ChartMetaData;
    private barContainers;
    private previousBars;
    private pendingSwapOffsets;
    ngOnChanges(changes: SimpleChanges): void;
    ngAfterViewChecked(): void;
    private playSwapAnimation;
    private computeSwapOffsets;
    private getBarStepPx;
    protected getBarColors(highlightTags: string[]): string[];
    protected getBarHeight(value: number): string;
    protected getDefaultColor(): string;
    protected getBarWidth(): string;
    protected getBarGap(): string;
    protected getChartHeight(): string;
    protected getShowLabel(): boolean;
    protected getShowValue(): boolean;
    protected formatDigits(value: number | string): string;
    static ɵfac: i0.ɵɵFactoryDeclaration<ChartRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<ChartRenderer, "chart-renderer", never, { "state": { "alias": "state"; "required": false; }; "metadata": { "alias": "metadata"; "required": false; }; }, {}, never, never, true, never>;
}

type GraphNodeState = {
    id: string;
    label: string;
    highlightTags: string[];
};

type GraphEdgeState = {
    id: string;
    source: string;
    target: string;
    label: string;
    highlightTags: string[];
};

type GraphState = {
    name: string;
    nodes: GraphNodeState[];
    edges: GraphEdgeState[];
};

type GraphHighlightTag = {
    tag: string;
    color: string;
};

type GraphMetaData = {
    defaultNodeColor?: string;
    defaultEdgeColor?: string;
    nodeHighlightTags?: GraphHighlightTag[];
    edgeHighlightTags?: GraphHighlightTag[];
    minHeight?: string;
};

declare class GraphRenderer implements OnInit, AfterViewInit, OnChanges, OnDestroy {
    state: GraphState;
    metadata: GraphMetaData;
    compact: boolean;
    protected cyContainer: ElementRef<HTMLDivElement>;
    private readonly layoutService;
    private readonly layoutsByName;
    private _currentLayout;
    private _isInitialized;
    private _cy;
    private _layoutSubscription;
    private _resizeObserver;
    get minHeight(): string;
    ngOnInit(): void;
    ngAfterViewInit(): void;
    ngOnChanges(changes: SimpleChanges): void;
    ngOnDestroy(): void;
    changeLayout(layout: LayoutOptions): void;
    private resolveColor;
    private renderGraph;
    static ɵfac: i0.ɵɵFactoryDeclaration<GraphRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<GraphRenderer, "graph-renderer", never, { "state": { "alias": "state"; "required": false; }; "metadata": { "alias": "metadata"; "required": false; }; "compact": { "alias": "compact"; "required": false; }; }, {}, never, never, true, never>;
}

type GraphLayoutName = 'circle' | 'concentric' | 'breadthfirst';
interface GraphLayoutOption {
    label: string;
    value: GraphLayoutName;
}
declare const GRAPH_LAYOUT_OPTIONS: GraphLayoutOption[];
declare class GraphLayoutService {
    private readonly layoutSubject;
    readonly layout$: rxjs.Observable<GraphLayoutName>;
    get currentLayout(): GraphLayoutName;
    setLayout(layout: GraphLayoutName): void;
    static ɵfac: i0.ɵɵFactoryDeclaration<GraphLayoutService, never>;
    static ɵprov: i0.ɵɵInjectableDeclaration<GraphLayoutService>;
}

type LogState = {
    name: string;
    message: string;
};

type LogMetaData = {
    defaultColor?: string;
    minHeight?: string;
};

declare class LogRenderer {
    state: LogState;
    metadata: LogMetaData;
    getMinHeight(): string;
    getColor(): string;
    static ɵfac: i0.ɵɵFactoryDeclaration<LogRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<LogRenderer, "log-renderer", never, { "state": { "alias": "state"; "required": false; }; "metadata": { "alias": "metadata"; "required": false; }; }, {}, never, never, true, never>;
}

type FrameState<T = unknown> = {
    id: string;
    type: string;
    state: T;
};

type Frame = FrameState[];

type Animation = Frame[];

type ObjectMetadataEntryBase = {
    id?: string;
    type: string;
};

type Array2DMetadataEntry = ObjectMetadataEntryBase & {
    type: 'Array2D';
    metadata: Array2DMetaData;
};

type ChartMetadataEntry = ObjectMetadataEntryBase & {
    type: 'Chart';
    metadata: ChartMetaData;
};

type GraphMetadataEntry = ObjectMetadataEntryBase & {
    type: 'Graph';
    metadata: GraphMetaData;
};

type StackHighlightTag = {
    tag: string;
    color: string;
};

type StackMetaData = {
    defaultColor?: string;
    topColor?: string;
    pushColor?: string;
    popColor?: string;
    highlightTags?: StackHighlightTag[];
    emptyLabel?: string;
    sizeLabel?: string;
};

type ObjectMetadata = ChartMetaData | GraphMetaData | Array2DMetaData | LogMetaData | StackMetaData;

interface IRenderer {
    render(state: unknown, metadata?: ObjectMetadata): string;
}

type LogMetadataEntry = ObjectMetadataEntryBase & {
    type: 'Log';
    metadata: LogMetaData;
};

type StackMetadataEntry = ObjectMetadataEntryBase & {
    type: 'Stack';
    metadata: StackMetaData;
};

type ObjectMetaDataEntry = ChartMetadataEntry | GraphMetadataEntry | Array2DMetadataEntry | LogMetadataEntry | StackMetadataEntry;

type RendererMetadata = {
    documentName?: string;
    objectMetaData?: ObjectMetaDataEntry[];
};

type StackItemState = {
    id: string;
    label: string;
    highlightTags: string[];
};

type StackOperationKind = 'init' | 'push' | 'pop' | 'idle';
type StackOperationState = {
    id: number;
    kind: StackOperationKind;
    label?: string;
};

type StackState = {
    name: string;
    items: StackItemState[];
    lastOperation: StackOperationState;
};

declare class WebRenderer {
    animation: Animation;
    rendererMetadata: RendererMetadata;
    frameIndex: number;
    hasPlayer: boolean;
    showTitle: boolean;
    compact: boolean;
    get currentFrame(): Frame | null;
    protected getDocumentName(): string;
    protected onFrameIndexChange(frameIndex: number): void;
    protected convertToGraphState(state: unknown): GraphState;
    protected convertToChartState(state: unknown): ChartState;
    protected convertToArray2dState(state: unknown): Array2dState;
    protected convertToLogState(state: unknown): LogState;
    protected convertToStackState(state: unknown): StackState;
    protected getMetaData(type: string, id: string): ObjectMetadata;
    protected convertToGraphMetadata(metadata: ObjectMetadata): GraphMetaData;
    protected convertToChartMetaData(metadata: ObjectMetadata): ChartMetaData;
    protected convertToArray2DMetaData(metadata: ObjectMetadata): Array2DMetaData;
    protected convertToLogMetaData(metadata: ObjectMetadata): LogMetaData;
    protected convertToStackMetaData(metadata: ObjectMetadata): StackMetaData;
    static ɵfac: i0.ɵɵFactoryDeclaration<WebRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<WebRenderer, "web-renderer", never, { "animation": { "alias": "animation"; "required": false; }; "rendererMetadata": { "alias": "rendererMetadata"; "required": false; }; "frameIndex": { "alias": "frameIndex"; "required": false; }; "hasPlayer": { "alias": "hasPlayer"; "required": false; }; "showTitle": { "alias": "showTitle"; "required": false; }; "compact": { "alias": "compact"; "required": false; }; }, {}, never, never, true, never>;
}

declare class StackRenderer {
    state: StackState;
    metadata?: StackMetaData;
    compact: boolean;
    protected get emptyLabel(): string;
    protected get sizeLabel(): string;
    protected get pushEvents(): Array<{
        id: number;
        label: string;
    }>;
    protected get popEvents(): Array<{
        id: number;
        label: string;
    }>;
    protected get idleBanner(): string;
    protected get pushBadgeColor(): string | null;
    protected get popBadgeColor(): string | null;
    protected resolveItemColor(item: StackItemState, isTop: boolean): string | null;
    static ɵfac: i0.ɵɵFactoryDeclaration<StackRenderer, never>;
    static ɵcmp: i0.ɵɵComponentDeclaration<StackRenderer, "stack-renderer", never, { "state": { "alias": "state"; "required": false; }; "metadata": { "alias": "metadata"; "required": false; }; "compact": { "alias": "compact"; "required": false; }; }, {}, never, never, true, never>;
}

export { Array2DHighlightLayer, Array2DRenderer, ChartHighlightLayer, ChartRenderer, GRAPH_LAYOUT_OPTIONS, GraphLayoutService, GraphRenderer, LogRenderer, StackRenderer, WebPlayer, WebRenderer };
export type { Animation, Array2DHighlightTag, Array2DMetaData, Array2DMetadataEntry, Array2dCellState, Array2dState, ChartBarState, ChartHighlightTag, ChartMetaData, ChartMetadataEntry, ChartState, Frame, FrameState, GraphEdgeState, GraphHighlightTag, GraphLayoutName, GraphLayoutOption, GraphMetaData, GraphMetadataEntry, GraphNodeState, GraphState, IRenderer, LogMetaData, LogMetadataEntry, LogState, ObjectMetaDataEntry, ObjectMetadata, ObjectMetadataEntryBase, RendererMetadata, StackHighlightTag, StackItemState, StackMetaData, StackMetadataEntry, StackOperationKind, StackOperationState, StackState };
