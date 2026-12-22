import {
  Array2DInitParams,
  Array2dRecorder,
  ChartInitParams,
  ChartRecorder,
  GraphInitParams,
  GraphRecorder,
  RecorderEngine,
  Recording,
} from '@algorithm-visualizer/typescript-recorder';
import type { Language } from '../core/services/language.service';
import type { NlStackFrameItem, NlStackSnapshot } from './nl-algorithm-runner';

export type VisualizationKind = 'chart' | 'array2d' | 'graph';

export interface PythonExecutionFrame {
  line: number | null;
  variables: Record<string, unknown>;
  array: number[];
  changedIndices: number[];
  changeType: 'none' | 'active' | 'swap' | 'sorted';
}

export interface CustomRunError {
  message: string;
  line: number | null;
}

export interface CustomRunResult {
  recording: Recording | null;
  execution: PythonExecutionFrame[];
  visualizationKind: VisualizationKind;
  hasSecondaryPanels?: boolean;
  stackSnapshots?: NlStackSnapshot[] | null;
  output?: string[];
  error: CustomRunError | null;
}

interface WorkerFrame {
  line: number | null;
  variables: Record<string, unknown>;
  array: number[];
  depth?: number;
  action?: 'line' | 'call' | 'return';
  actionLabel?: string | null;
  returnValue?: unknown;
  output?: string[];
}

interface WorkerResponse {
  type: 'ready' | 'result' | 'error';
  frames?: WorkerFrame[];
  output?: string[];
  error?: {
    message: string;
    line: number | null;
  };
}

const MAX_TRACE_STEPS = 4000;
const MAX_VISIBLE_CELLS = 30;
const MAX_SECONDARY_PANELS = 3;

const INDEX_VAR_PATTERN =
  /^(i|j|k|l|r|low|high|lo|hi|left|right|mid|middle|idx|index|pos|ptr|start|end|min_idx|max_idx|pivot|found)$/;

const CHART_METADATA_ENTRY = {
  type: 'Chart' as const,
  metadata: {
    defaultColor: 'color-mix(in srgb, var(--color-text-primary) 22%, var(--color-surface))',
    highlightTags: [
      { tag: 'active', color: 'var(--color-viz-active)' },
      { tag: 'swap', color: 'var(--color-viz-swapping)' },
      { tag: 'sorted', color: 'var(--color-viz-sorted)' },
    ],
  },
};

const ARRAY2D_METADATA_ENTRY = {
  type: 'Array2D' as const,
  metadata: {
    defaultColor: 'color-mix(in srgb, var(--color-text-primary) 14%, var(--color-surface))',
    highlightTags: [
      { tag: 'active', color: 'var(--color-viz-active)' },
      { tag: 'swap', color: 'var(--color-viz-swapping)' },
      { tag: 'sorted', color: 'var(--color-viz-sorted)' },
      { tag: 'comparing', color: 'var(--color-viz-comparing)' },
    ],
  },
};

const GRAPH_METADATA_ENTRY = {
  type: 'Graph' as const,
  metadata: {
    defaultNodeColor: 'color-mix(in srgb, var(--color-text-primary) 24%, var(--color-surface))',
    defaultEdgeColor: 'color-mix(in srgb, var(--color-text-secondary) 70%, transparent)',
    nodeHighlightTags: [
      { tag: 'open', color: 'var(--color-viz-active)' },
      { tag: 'current', color: 'var(--color-viz-comparing)' },
      { tag: 'closed', color: 'var(--color-viz-sorted)' },
      { tag: 'visit', color: 'var(--color-viz-explored)' },
    ],
    edgeHighlightTags: [
      { tag: 'compare', color: 'var(--color-viz-comparing)' },
      { tag: 'path', color: 'var(--color-viz-active)' },
      { tag: 'final-path', color: 'var(--color-viz-sorted)' },
    ],
  },
};

let sharedWorker: Worker | null = null;

function getPythonWorker(): Worker {
  if (sharedWorker) {
    return sharedWorker;
  }

  sharedWorker = new Worker(
    new URL('./python-execution.worker', import.meta.url),
    { type: 'module' },
  );

  return sharedWorker;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPlainMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitiveNodeId(value: unknown): value is string | number {
  return (
    (typeof value === 'string' && value.length > 0 && value.length <= 24) ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function formatCellValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value === null || value === undefined) {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatMapEntries(map: Record<string, unknown>): string[] {
  return Object.entries(map)
    .slice(0, MAX_VISIBLE_CELLS)
    .map(([k, v]) => `${k} → ${formatCellValue(v)}`);
}

function changedIndicesGeneric<T>(
  previous: T[],
  current: T[],
  equals: (a: T, b: T) => boolean,
): number[] {
  const result: number[] = [];
  const length = Math.max(previous.length, current.length);

  for (let i = 0; i < length; i += 1) {
    if (i >= previous.length || i >= current.length || !equals(previous[i], current[i])) {
      result.push(i);
    }
  }

  return result;
}

function isSimpleSwap(previous: number[], current: number[], indices: number[]): boolean {
  if (indices.length !== 2 || previous.length !== current.length) {
    return false;
  }

  const [a, b] = indices;
  return previous[a] === current[b] && previous[b] === current[a];
}

function isNonDecreasing(values: number[]): boolean {
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < values[i - 1]) {
      return false;
    }
  }
  return true;
}

export function detectVisualizationKind(workerFrames: WorkerFrame[]): VisualizationKind {
  let firstLength: number | null = null;

  for (const frame of workerFrames) {
    const length = Array.isArray(frame.array) ? frame.array.length : 0;

    if (firstLength === null) {
      firstLength = length;
      continue;
    }

    if (length !== firstLength) {
      return 'array2d';
    }
  }

  return 'chart';
}

type LengthChangeOp<T> =
  | { kind: 'none' }
  | { kind: 'append'; values: T[] }
  | { kind: 'prepend'; values: T[] }
  | { kind: 'truncateEnd'; count: number }
  | { kind: 'truncateStart'; count: number }
  | { kind: 'rebuild' };

function detectLengthChangeGeneric<T>(
  previous: T[],
  current: T[],
  equals: (a: T, b: T) => boolean,
): LengthChangeOp<T> {
  if (current.length > previous.length) {
    const grew = current.length - previous.length;
    if (previous.every((value, index) => equals(value, current[index]))) {
      return { kind: 'append', values: current.slice(previous.length) };
    }
    if (previous.every((value, index) => equals(value, current[index + grew]))) {
      return { kind: 'prepend', values: current.slice(0, grew) };
    }
  } else if (current.length < previous.length) {
    const shrank = previous.length - current.length;
    if (current.every((value, index) => equals(value, previous[index]))) {
      return { kind: 'truncateEnd', count: shrank };
    }
    if (current.every((value, index) => equals(value, previous[index + shrank]))) {
      return { kind: 'truncateStart', count: shrank };
    }
  }
  return current.length === previous.length ? { kind: 'none' } : { kind: 'rebuild' };
}

function toEntry(value: number, index: number): { value: number; label: string } {
  return { value, label: index.toString() };
}

class ArrayPanelTracker {
  private readonly recorder: Array2dRecorder;
  private prev: string[] = [];

  public constructor(recorderEngine: RecorderEngine, name: string, id: string) {
    const initParams: Array2DInitParams = {
      name,
      values: [[]],
    };
    this.recorder = new Array2dRecorder(recorderEngine, initParams, id);
  }

  public update(
    rawCells: string[],
    explicitIndices?: number[],
    tag: 'active' | 'sorted' | 'swap' | 'comparing' = 'active',
  ): number[] {
    const next = rawCells.slice(0, MAX_VISIBLE_CELLS);

    if (this.prev.length > 0) {
      this.recorder.clearCellsHighlight({
        rowIndex: 0,
        startIndex: 0,
        endIndex: this.prev.length - 1,
      });
    }

    let indices: number[] = [];

    if (next.length === this.prev.length) {
      indices = explicitIndices ?? changedIndicesGeneric(this.prev, next, (a, b) => a === b);
      if (next.length > 0) {
        this.recorder.setCells({
          rowIndex: 0,
          startIndex: 0,
          values: next,
        });
      }
    } else {
      const change = detectLengthChangeGeneric(this.prev, next, (a, b) => a === b);
      switch (change.kind) {
        case 'append':
          this.recorder.pushCells({ rowIndex: 0, values: change.values });
          indices = explicitIndices ?? change.values.map((_, i) => this.prev.length + i);
          break;
        case 'prepend':
          this.recorder.unshiftCells({ rowIndex: 0, values: change.values });
          indices = explicitIndices ?? change.values.map((_, i) => i);
          break;
        case 'truncateEnd':
          this.recorder.popCells({ rowIndex: 0, count: change.count });
          indices = explicitIndices ?? [];
          break;
        case 'truncateStart':
          this.recorder.shiftCells({ rowIndex: 0, count: change.count });
          indices = explicitIndices ?? [];
          break;
        case 'rebuild':
          if (this.prev.length > 0) {
            this.recorder.popCells({ rowIndex: 0, count: this.prev.length });
          }
          if (next.length > 0) {
            this.recorder.pushCells({ rowIndex: 0, values: next });
          }
          indices =
            explicitIndices ??
            changedIndicesGeneric(this.prev, next, (a, b) => a === b).filter(
              (idx) => idx < next.length,
            );
          break;
        case 'none':
          break;
      }
    }

    const validIndices = indices.filter((idx) => idx >= 0 && idx < next.length);
    for (const index of validIndices) {
      this.recorder.setCellsHighlight({
        rowIndex: 0,
        startIndex: index,
        endIndex: index,
        highlightTags: [tag],
      });
    }

    this.prev = [...next];
    return validIndices;
  }
}

// ---------------------------------------------------------------------------
// Graph detection & visualization for Python
// ---------------------------------------------------------------------------

interface DetectedGraph {
  varName: string;
  nodes: string[];
  edges: Array<{ id: string; source: string; target: string }>;
  edgeLookup: Map<string, string>;
  isDirected: boolean;
}

function extractNeighbors(val: unknown): string[] | null {
  if (Array.isArray(val)) {
    const out: string[] = [];
    for (const item of val) {
      if (!isPrimitiveNodeId(item)) {
        return null;
      }
      out.push(String(item));
    }
    return out;
  }
  if (isPlainMap(val)) {
    const entries = Object.entries(val);
    const out: string[] = [];
    for (const [k, weight] of entries) {
      if (!isFiniteNumber(weight)) {
        return null;
      }
      out.push(k);
    }
    return out;
  }
  return null;
}

function isAdjacencyMap(value: unknown): boolean {
  if (!isPlainMap(value)) {
    return false;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    return false;
  }

  let hasAnyEdge = false;
  for (const [, rawNeighbors] of entries) {
    const neighbors = extractNeighbors(rawNeighbors);
    if (neighbors === null) {
      return false;
    }
    if (neighbors.length > 0) {
      hasAnyEdge = true;
    }
  }

  return hasAnyEdge;
}

function detectPythonGraph(frames: WorkerFrame[]): DetectedGraph | null {
  const candidates = new Set<string>();

  for (const frame of frames) {
    if ((frame.depth ?? 0) !== 0) {
      continue;
    }
    for (const [key, value] of Object.entries(frame.variables ?? {})) {
      if (isAdjacencyMap(value)) {
        candidates.add(key);
      }
    }
  }

  if (candidates.size === 0) {
    for (const frame of frames) {
      for (const [key, value] of Object.entries(frame.variables ?? {})) {
        if (isAdjacencyMap(value)) {
          candidates.add(key);
        }
      }
    }
  }

  if (candidates.size === 0) {
    return null;
  }

  const varName =
    Array.from(candidates).find((name) => /graph|adj|tree|net|dag/i.test(name)) ??
    Array.from(candidates)[0];

  const nodeSet = new Set<string>();
  const directedPairs = new Set<string>();

  for (const frame of frames) {
    const vars = frame.variables ?? {};
    if (!hasOwn(vars, varName)) {
      continue;
    }
    const raw = vars[varName];
    if (!isPlainMap(raw)) {
      continue;
    }

    for (const [u, rawNeighbors] of Object.entries(raw)) {
      nodeSet.add(u);
      const neighbors = extractNeighbors(rawNeighbors);
      if (!neighbors) {
        continue;
      }
      for (const v of neighbors) {
        nodeSet.add(v);
        directedPairs.add(`${u}\u0000${v}`);
      }
    }
  }

  const nodes = Array.from(nodeSet);
  if (nodes.length === 0) {
    return null;
  }

  let isSymmetric = directedPairs.size > 0;
  for (const pair of directedPairs) {
    const [u, v] = pair.split('\u0000');
    if (u !== v && !directedPairs.has(`${v}\u0000${u}`)) {
      isSymmetric = false;
      break;
    }
  }

  const isDirected = !isSymmetric;
  const edges: Array<{ id: string; source: string; target: string }> = [];
  const edgeLookup = new Map<string, string>();
  const added = new Set<string>();

  for (const pair of directedPairs) {
    const [u, v] = pair.split('\u0000');
    if (isDirected) {
      const id = `${u}->${v}`;
      if (!added.has(id)) {
        added.add(id);
        edges.push({ id, source: u, target: v });
      }
      edgeLookup.set(`${u}->${v}`, id);
    } else {
      const [a, b] = u <= v ? [u, v] : [v, u];
      const id = `${a}--${b}`;
      if (!added.has(id)) {
        added.add(id);
        edges.push({ id, source: a, target: b });
      }
      edgeLookup.set(`${u}->${v}`, id);
      edgeLookup.set(`${v}->${u}`, id);
    }
  }

  return { varName, nodes, edges, edgeLookup, isDirected };
}

function buildPythonGraphRecording(
  frames: WorkerFrame[],
  graph: DetectedGraph,
): { recording: Recording; execution: PythonExecutionFrame[]; hasSecondaryPanels: boolean } {
  const recorderEngine = new RecorderEngine();
  const nodeSet = new Set(graph.nodes);

  const listNames: string[] = [];
  const visitedNames = new Set<string>();

  for (const frame of frames) {
    if ((frame.depth ?? 0) !== 0) {
      continue;
    }
    for (const [key, val] of Object.entries(frame.variables ?? {})) {
      if (key === graph.varName) {
        continue;
      }
      if (/^(visited|seen)$/i.test(key) && (isPlainMap(val) || Array.isArray(val))) {
        visitedNames.add(key);
      } else if (Array.isArray(val) && !listNames.includes(key)) {
        listNames.push(key);
      } else if (isPlainMap(val) && !isAdjacencyMap(val)) {
        const keys = Object.keys(val);
        if (keys.some((k) => nodeSet.has(k))) {
          visitedNames.add(key);
        }
      }
    }
  }

  const frontierLists = new Set<string>(
    listNames.filter((name) => /^(q|queue|stack|st|frontier|open)$/i.test(name)),
  );
  const processedLists = new Set<string>(
    listNames.filter(
      (name) => !frontierLists.has(name) && /^(order|result|res|path|closed|ans|out)$/i.test(name),
    ),
  );

  const visibleAuxLists = listNames.slice(0, MAX_SECONDARY_PANELS);

  recorderEngine.beginGroup();
  const graphInitParam: GraphInitParams = {
    name: graph.varName,
    nodes: graph.nodes.map((id) => ({ id, label: id })),
    edges: graph.edges,
    isDirected: graph.isDirected,
  };
  const graphRecorder = new GraphRecorder(recorderEngine, graphInitParam, `py-graph-${graph.varName}`);

  const auxTrackers = new Map<string, ArrayPanelTracker>();
  for (const listName of visibleAuxLists) {
    auxTrackers.set(listName, new ArrayPanelTracker(recorderEngine, listName, `py-aux-${listName}`));
  }
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  const discoveredEdges = new Set<string>();
  let activeSource: string | null = null;
  let prevVars: Record<string, unknown> = {};
  let prevVisited = new Set<string>();

  for (const frame of frames) {
    const vars = frame.variables ?? {};
    recorderEngine.beginGroup();

    graphRecorder.clearAllNodesHighlight({});
    graphRecorder.clearAllEdgesHighlight({});

    const visitedNodes = new Set<string>();
    const frontierNodes = new Set<string>();
    const closedNodes = new Set<string>();

    for (const vName of visitedNames) {
      const raw = vars[vName];
      if (isPlainMap(raw)) {
        for (const [k, v] of Object.entries(raw)) {
          if (nodeSet.has(k) && Boolean(v)) {
            visitedNodes.add(k);
          }
        }
      } else if (Array.isArray(raw)) {
        for (const item of raw) {
          const id = String(item);
          if (nodeSet.has(id)) {
            visitedNodes.add(id);
          }
        }
      }
    }

    for (const listName of frontierLists) {
      const arr = vars[listName];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const id = String(item);
          if (nodeSet.has(id)) {
            frontierNodes.add(id);
          }
        }
      }
    }

    for (const listName of processedLists) {
      const arr = vars[listName];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const id = String(item);
          if (nodeSet.has(id)) {
            closedNodes.add(id);
          }
        }
      }
    }

    let currentNode: string | null = null;
    let comparingEdge: string | null = null;

    for (const srcKey of ['u', 'curr', 'current', 'node']) {
      if (hasOwn(vars, srcKey) && isPrimitiveNodeId(vars[srcKey])) {
        const id = String(vars[srcKey]);
        if (nodeSet.has(id) && vars[srcKey] !== prevVars[srcKey]) {
          activeSource = id;
          currentNode = id;
        }
      }
    }

    for (const nbKey of ['v', 'neighbor', 'nxt', 'next_node']) {
      if (hasOwn(vars, nbKey) && isPrimitiveNodeId(vars[nbKey])) {
        const id = String(vars[nbKey]);
        if (nodeSet.has(id) && vars[nbKey] !== prevVars[nbKey]) {
          currentNode = id;
          if (activeSource && activeSource !== id) {
            const eid = graph.edgeLookup.get(`${activeSource}->${id}`);
            if (eid) {
              comparingEdge = eid;
            }
          }
        }
      }
    }

    for (const nodeId of visitedNodes) {
      if (!prevVisited.has(nodeId) && activeSource) {
        const eid = graph.edgeLookup.get(`${activeSource}->${nodeId}`);
        if (eid) {
          discoveredEdges.add(eid);
        }
        currentNode = nodeId;
      }
    }

    for (const id of graph.nodes) {
      let tag: string | null = null;
      if (id === currentNode) {
        tag = 'current';
      } else if (closedNodes.has(id)) {
        tag = 'closed';
      } else if (frontierNodes.has(id)) {
        tag = 'open';
      } else if (visitedNodes.has(id)) {
        tag = 'visit';
      }

      if (tag) {
        graphRecorder.setNodeHighlight({ id, highlightTags: [tag] });
      }
    }

    for (const eid of discoveredEdges) {
      graphRecorder.setEdgeHighlight({ id: eid, highlightTags: ['final-path'] });
    }
    if (comparingEdge) {
      graphRecorder.setEdgeHighlight({ id: comparingEdge, highlightTags: ['compare'] });
    }

    for (const [listName, tracker] of auxTrackers.entries()) {
      const val = vars[listName];
      const cells = Array.isArray(val) ? val.map(formatCellValue) : [];
      const tag = processedLists.has(listName) ? 'sorted' : 'active';
      tracker.update(cells, undefined, tag);
    }

    recorderEngine.endGroup();

    execution.push({
      line: frame.line,
      variables: vars,
      array: [],
      changedIndices: [],
      changeType: currentNode ? 'active' : 'none',
    });

    prevVars = vars;
    prevVisited = visitedNodes;
  }

  return {
    recording: recorderEngine.getRecording(),
    execution,
    hasSecondaryPanels: auxTrackers.size > 0,
  };
}

// ---------------------------------------------------------------------------
// Structure inspection for Python (Chart / Secondary Panels / Stack / Call Stack)
// ---------------------------------------------------------------------------

interface PythonListStats {
  name: string;
  allNumeric: boolean;
  initialLen: number;
  maxLen: number;
  appendEndCount: number;
  popEndCount: number;
  popStartCount: number;
  prependCount: number;
  inPlaceMutationCount: number;
}

function collectPythonStructures(frames: WorkerFrame[]): {
  lists: PythonListStats[];
  maps: string[];
} {
  const scopeFrames = frames.some((f) => (f.depth ?? 0) === 0)
    ? frames.filter((f) => (f.depth ?? 0) === 0)
    : frames;

  const listMap = new Map<string, PythonListStats>();
  const prevSnapshots = new Map<string, string[]>();
  const maps: string[] = [];

  for (const frame of scopeFrames) {
    for (const [key, val] of Object.entries(frame.variables ?? {})) {
      if (Array.isArray(val)) {
        const numericNow = val.every(isFiniteNumber);
        const cells = val.slice(0, MAX_VISIBLE_CELLS).map(formatCellValue);
        const existing = listMap.get(key);

        if (!existing) {
          listMap.set(key, {
            name: key,
            allNumeric: numericNow,
            initialLen: val.length,
            maxLen: val.length,
            appendEndCount: 0,
            popEndCount: 0,
            popStartCount: 0,
            prependCount: 0,
            inPlaceMutationCount: 0,
          });
          prevSnapshots.set(key, cells);
        } else {
          if (!numericNow) {
            existing.allNumeric = false;
          }
          if (val.length > existing.maxLen) {
            existing.maxLen = val.length;
          }

          const prev = prevSnapshots.get(key) ?? [];
          if (cells.length === prev.length) {
            if (changedIndicesGeneric(prev, cells, (a, b) => a === b).length > 0) {
              existing.inPlaceMutationCount += 1;
            }
          } else {
            const change = detectLengthChangeGeneric(prev, cells, (a, b) => a === b);
            switch (change.kind) {
              case 'append':
                existing.appendEndCount += 1;
                break;
              case 'prepend':
                existing.prependCount += 1;
                break;
              case 'truncateEnd':
                existing.popEndCount += 1;
                break;
              case 'truncateStart':
                existing.popStartCount += 1;
                break;
              default:
                break;
            }
          }
          prevSnapshots.set(key, cells);
        }
      } else if (isPlainMap(val) && !maps.includes(key)) {
        maps.push(key);
      }
    }
  }

  return { lists: Array.from(listMap.values()), maps };
}

function isPureLifoStack(list: PythonListStats): boolean {
  if (list.popStartCount > 0 || list.prependCount > 0 || list.inPlaceMutationCount > 0) {
    return false;
  }
  if (list.popEndCount > 0) {
    return true;
  }
  return /^(stack|st)$/i.test(list.name) && list.appendEndCount > 0;
}

function pickPrimaryPythonChartList(lists: PythonListStats[]): PythonListStats | null {
  const candidates = lists.filter(
    (l) =>
      l.allNumeric &&
      l.maxLen > 0 &&
      l.popEndCount === 0 &&
      l.popStartCount === 0 &&
      !isPureLifoStack(l),
  );
  if (candidates.length === 0) {
    return null;
  }

  const mutated = candidates.find((l) => l.inPlaceMutationCount > 0);
  if (mutated) {
    return mutated;
  }

  const nonEmptyStart = candidates.filter((l) => l.initialLen > 0);
  if (nonEmptyStart.length > 0) {
    return nonEmptyStart.sort((a, b) => b.maxLen - a.maxLen)[0];
  }

  return candidates.sort((a, b) => b.maxLen - a.maxLen)[0];
}

function detectChangedPointer(
  prevVars: Record<string, unknown>,
  currVars: Record<string, unknown>,
  arrayLength: number,
): { indices: number[]; changeType: PythonExecutionFrame['changeType'] } {
  if (arrayLength <= 0) {
    return { indices: [], changeType: 'none' };
  }

  const priorityOrder = ['found', 'mid', 'middle', 'pivot', 'min_idx', 'max_idx', 'i', 'j', 'k', 'low', 'high', 'left', 'right'];
  const keys = [
    ...priorityOrder.filter((k) => hasOwn(currVars, k)),
    ...Object.keys(currVars).filter((k) => !priorityOrder.includes(k) && INDEX_VAR_PATTERN.test(k)),
  ];

  for (const key of keys) {
    const val = currVars[key];
    if (
      val !== prevVars[key] &&
      isFiniteNumber(val) &&
      Number.isInteger(val) &&
      val >= 0 &&
      val < arrayLength
    ) {
      return {
        indices: [val],
        changeType: key === 'found' ? 'sorted' : 'active',
      };
    }
  }

  return { indices: [], changeType: 'none' };
}

function buildPythonChartWithPanelsRecording(
  frames: WorkerFrame[],
  trackedName: string,
  secondaryLists: string[],
  secondaryMaps: string[],
): { recording: Recording; execution: PythonExecutionFrame[]; hasSecondaryPanels: boolean } {
  const recorderEngine = new RecorderEngine();

  const secondarySpecs: Array<{ name: string; kind: 'list' | 'map' }> = [
    ...secondaryMaps.map((name) => ({ name, kind: 'map' as const })),
    ...secondaryLists.map((name) => ({ name, kind: 'list' as const })),
  ].slice(0, MAX_SECONDARY_PANELS);

  recorderEngine.beginGroup();
  const chartInitParams: ChartInitParams = {
    name: trackedName,
    values: [],
  };
  const chartRecorder = new ChartRecorder(recorderEngine, chartInitParams, `py-chart-${trackedName}`);

  const secondaryTrackers = new Map<string, { kind: 'list' | 'map'; tracker: ArrayPanelTracker }>();
  for (const spec of secondarySpecs) {
    secondaryTrackers.set(spec.name, {
      kind: spec.kind,
      tracker: new ArrayPanelTracker(recorderEngine, spec.name, `py-sec-${spec.name}`),
    });
  }
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  let previousArray: number[] = [];
  let prevVars: Record<string, unknown> = {};
  let arrayEverMutated = false;

  for (const workerFrame of frames) {
    const vars = workerFrame.variables ?? {};
    let currentArray = previousArray;

    if (hasOwn(vars, trackedName) && Array.isArray(vars[trackedName])) {
      currentArray = (vars[trackedName] as unknown[])
        .filter(isFiniteNumber)
        .slice(0, MAX_VISIBLE_CELLS);
    } else if (Array.isArray(workerFrame.array) && workerFrame.array.length > 0) {
      currentArray = workerFrame.array.filter(isFiniteNumber).slice(0, MAX_VISIBLE_CELLS);
    }

    recorderEngine.beginGroup();
    if (previousArray.length > 0) {
      chartRecorder.clearCellsHighlight({
        startIndex: 0,
        endIndex: previousArray.length - 1,
      });
    }

    let indices: number[] = [];
    let changeType: PythonExecutionFrame['changeType'] = 'none';

    if (currentArray.length === previousArray.length) {
      indices = changedIndicesGeneric(previousArray, currentArray, (a, b) => a === b);
      if (indices.length > 0) {
        arrayEverMutated = true;
        changeType = isSimpleSwap(previousArray, currentArray, indices) ? 'swap' : 'active';
      } else {
        const pointer = detectChangedPointer(prevVars, vars, currentArray.length);
        indices = pointer.indices;
        changeType = pointer.changeType;
      }

      if (currentArray.length > 0) {
        chartRecorder.setCells({
          startIndex: 0,
          values: currentArray.map(toEntry),
        });
      }
    } else {
      if (previousArray.length > 0) {
        arrayEverMutated = true;
      }
      const change = detectLengthChangeGeneric(previousArray, currentArray, (a, b) => a === b);
      switch (change.kind) {
        case 'append':
          chartRecorder.pushCells({
            values: change.values.map((value, i) => toEntry(value, previousArray.length + i)),
          });
          indices = change.values.map((_, i) => previousArray.length + i);
          changeType = 'active';
          break;
        case 'prepend':
          chartRecorder.unshiftCells({ values: change.values.map(toEntry) });
          indices = change.values.map((_, i) => i);
          changeType = 'active';
          break;
        case 'truncateEnd':
          chartRecorder.popCells({ count: change.count });
          break;
        case 'truncateStart':
          chartRecorder.shiftCells({ count: change.count });
          break;
        case 'rebuild':
          if (previousArray.length > 0) {
            chartRecorder.popCells({ count: previousArray.length });
          }
          if (currentArray.length > 0) {
            chartRecorder.pushCells({ values: currentArray.map(toEntry) });
          }
          break;
        case 'none':
          break;
      }
    }

    if (indices.length > 0) {
      const tag = changeType === 'swap' ? 'swap' : changeType === 'sorted' ? 'sorted' : 'active';
      for (const index of indices) {
        chartRecorder.setCellsHighlight({
          startIndex: index,
          endIndex: index,
          highlightTags: [tag],
        });
      }
    }

    for (const [name, entry] of secondaryTrackers.entries()) {
      const rawVal = vars[name];
      if (entry.kind === 'map') {
        const cells = isPlainMap(rawVal) ? formatMapEntries(rawVal) : [];
        entry.tracker.update(cells, undefined, 'active');
      } else {
        const cells = Array.isArray(rawVal) ? rawVal.map(formatCellValue) : [];
        entry.tracker.update(cells, undefined, 'sorted');
      }
    }

    recorderEngine.endGroup();

    execution.push({
      line: workerFrame.line,
      variables: vars,
      array: [...currentArray],
      changedIndices: indices,
      changeType,
    });

    previousArray = [...currentArray];
    prevVars = vars;
  }

  if (arrayEverMutated && previousArray.length > 1 && isNonDecreasing(previousArray)) {
    recorderEngine.beginGroup();
    chartRecorder.setCellsHighlight({
      startIndex: 0,
      endIndex: previousArray.length - 1,
      highlightTags: ['sorted'],
    });
    recorderEngine.endGroup();

    const last = execution[execution.length - 1];
    execution.push({
      line: last.line,
      variables: last.variables,
      array: [...previousArray],
      changedIndices: previousArray.map((_, index) => index),
      changeType: 'sorted',
    });
  }

  return {
    recording: recorderEngine.getRecording(),
    execution,
    hasSecondaryPanels: secondaryTrackers.size > 0,
  };
}

function buildPythonFallbackRecording(
  frames: WorkerFrame[],
  lists: PythonListStats[],
  maps: string[],
  language: Language,
): {
  recording: Recording;
  execution: PythonExecutionFrame[];
  hasSecondaryPanels: boolean;
  stackSnapshots: NlStackSnapshot[] | null;
} {
  const recorderEngine = new RecorderEngine();
  const hasCalls = frames.some((f) => f.action === 'call');
  const hasStructuredVars = lists.length > 0 || maps.length > 0;
  const isPureStackList = lists.length === 1 && maps.length === 0 && isPureLifoStack(lists[0]);
  const useRealStackView = isPureStackList || (!hasStructuredVars && hasCalls);

  const stackTitle = isPureStackList
    ? lists[0].name
    : language === 'fa'
      ? 'پشته فراخوانی (Call Stack)'
      : 'Call Stack';

  recorderEngine.beginGroup();

  const varTrackers = new Map<string, { kind: 'list' | 'map'; tracker: ArrayPanelTracker }>();
  let stateTracker: ArrayPanelTracker | null = null;

  if (hasStructuredVars) {
    const specs: Array<{ name: string; kind: 'list' | 'map' }> = [
      ...lists.map((l) => ({ name: l.name, kind: 'list' as const })),
      ...maps.map((name) => ({ name, kind: 'map' as const })),
    ].slice(0, MAX_SECONDARY_PANELS + 1);

    for (const spec of specs) {
      varTrackers.set(spec.name, {
        kind: spec.kind,
        tracker: new ArrayPanelTracker(recorderEngine, spec.name, `py-arr-${spec.name}`),
      });
    }
  } else {
    stateTracker = new ArrayPanelTracker(
      recorderEngine,
      hasCalls
        ? stackTitle
        : language === 'fa'
          ? 'وضعیت متغیرها'
          : 'Variables State',
      'py-state-trace',
    );
  }

  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  const stackSnapshots: NlStackSnapshot[] | null = useRealStackView
    ? [
        {
          opId: 0,
          title: stackTitle,
          frames: [],
          op: 'idle',
          opLabel: null,
          poppedLabel: null,
          output: [],
          justPrinted: false,
        },
      ]
    : null;

  const stackItems: NlStackFrameItem[] = [];
  let prevStackLabels: string[] = [];
  let prevOutputCount = 0;
  let nextFrameId = 1;
  let opCounter = 1;

  for (const frame of frames) {
    const vars = frame.variables ?? {};
    const currOutput = frame.output ?? [];
    const justPrinted = currOutput.length > prevOutputCount;
    const latestPrinted = justPrinted ? currOutput[currOutput.length - 1] : null;
    prevOutputCount = currOutput.length;

    recorderEngine.beginGroup();
    let changed = false;

    let snapOp: 'idle' | 'push' | 'pop' = 'idle';
    let snapOpLabel: string | null = null;
    let snapPoppedLabel: string | null = null;

    if (hasStructuredVars) {
      for (const [name, entry] of varTrackers.entries()) {
        const raw = vars[name];
        const cells =
          entry.kind === 'map'
            ? isPlainMap(raw)
              ? formatMapEntries(raw)
              : []
            : Array.isArray(raw)
              ? raw.map(formatCellValue)
              : [];
        const idx = entry.tracker.update(cells, undefined, 'active');
        if (idx.length > 0) {
          changed = true;
        }
      }

      if (isPureStackList) {
        const listName = lists[0].name;
        const raw = vars[listName];
        const nextLabels = Array.isArray(raw)
          ? raw.slice(0, MAX_VISIBLE_CELLS).map(formatCellValue)
          : prevStackLabels;

        const change = detectLengthChangeGeneric(prevStackLabels, nextLabels, (a, b) => a === b);
        if (change.kind === 'append') {
          for (const val of change.values) {
            stackItems.push({ id: nextFrameId++, label: val });
          }
          const lastAdded = change.values[change.values.length - 1];
          snapOp = 'push';
          snapOpLabel = `push ${lastAdded}`;
          changed = true;
        } else if (change.kind === 'truncateEnd') {
          let lastPopped: string | null = null;
          for (let c = 0; c < change.count; c += 1) {
            const removed = stackItems.pop();
            if (removed) {
              lastPopped = removed.label;
            }
          }
          snapOp = 'pop';
          snapPoppedLabel = lastPopped;
          snapOpLabel = lastPopped ? `pop ${lastPopped}` : 'pop';
          changed = true;
        } else if (change.kind === 'rebuild') {
          stackItems.length = 0;
          for (const lbl of nextLabels) {
            stackItems.push({ id: nextFrameId++, label: lbl });
          }
          changed = true;
        } else if (justPrinted && latestPrinted !== null) {
          snapOpLabel = `print ${latestPrinted}`;
          changed = true;
        }

        prevStackLabels = [...nextLabels];
      }
    } else if (hasCalls) {
      if (frame.action === 'call' && frame.actionLabel) {
        stackItems.push({ id: nextFrameId++, label: frame.actionLabel });
        snapOp = 'push';
        snapOpLabel = `push ${frame.actionLabel}`;
        changed = true;
      } else if (frame.action === 'return') {
        const popped = stackItems.pop();
        const retSuffix =
          frame.returnValue !== null && frame.returnValue !== undefined
            ? ` → ${formatCellValue(frame.returnValue)}`
            : '';
        const baseLabel = popped?.label ?? frame.actionLabel ?? 'return';
        snapPoppedLabel = `${baseLabel}${retSuffix}`;
        snapOp = 'pop';
        snapOpLabel = `pop ${snapPoppedLabel}`;
        changed = true;
      } else if (justPrinted && latestPrinted !== null) {
        snapOpLabel = `print ${latestPrinted}`;
        changed = true;
      }

      stateTracker?.update(
        stackItems.map((item) => item.label),
        stackItems.length > 0 ? [stackItems.length - 1] : [],
        'active',
      );
    } else if (stateTracker) {
      const entries = Object.entries(vars)
        .slice(0, MAX_VISIBLE_CELLS)
        .map(([k, v]) => `${k} = ${formatCellValue(v)}`);
      const idx = stateTracker.update(entries, undefined, 'active');
      if (idx.length > 0) {
        changed = true;
      }
    }

    recorderEngine.endGroup();

    execution.push({
      line: frame.line,
      variables: vars,
      array: [],
      changedIndices: [],
      changeType: changed ? 'active' : 'none',
    });

    if (stackSnapshots) {
      stackSnapshots.push({
        opId: opCounter++,
        title: stackTitle,
        frames: stackItems.map((item) => ({ ...item })),
        op: snapOp,
        opLabel: snapOpLabel,
        poppedLabel: snapPoppedLabel,
        output: currOutput.slice(-MAX_VISIBLE_CELLS),
        justPrinted,
      });
    }
  }

  return {
    recording: recorderEngine.getRecording(),
    execution,
    hasSecondaryPanels: false,
    stackSnapshots,
  };
}

export async function runCustomArrayAlgorithm(
  userCode: string,
  language: Language = 'en',
): Promise<CustomRunResult> {
  const code = userCode.replace(/\r\n/g, '\n');

  if (!code.trim()) {
    return {
      recording: null,
      execution: [],
      visualizationKind: 'chart',
      hasSecondaryPanels: false,
      stackSnapshots: null,
      output: [],
      error: {
        message: language === 'fa' ? 'کد Python نمی‌تواند خالی باشد.' : 'Python code cannot be empty.',
        line: null,
      },
    };
  }

  const worker = getPythonWorker();

  return new Promise<CustomRunResult>((resolve) => {
    let settled = false;

    const finish = (result: CustomRunResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      resolve(result);
    };

    const onMessage = (event: MessageEvent<WorkerResponse>): void => {
      const response = event.data;

      if (response.type === 'result') {
        try {
          const frames = response.frames ?? [];
          const output = response.output ?? [];

          // 1. Graph algorithms (BFS, DFS, etc.)
          const detectedGraph = detectPythonGraph(frames);
          if (detectedGraph) {
            const built = buildPythonGraphRecording(frames, detectedGraph);
            finish({
              recording: built.recording,
              execution: built.execution,
              visualizationKind: 'graph',
              hasSecondaryPanels: built.hasSecondaryPanels,
              stackSnapshots: null,
              output,
              error: null,
            });
            return;
          }

          // 2. Numeric array algorithms (Sorting, Binary Search, Fibonacci DP, Two Sum)
          const { lists, maps } = collectPythonStructures(frames);
          const primaryChart = pickPrimaryPythonChartList(lists);

          if (primaryChart) {
            const secondaryLists = lists
              .filter((l) => l.name !== primaryChart.name)
              .map((l) => l.name);
            const built = buildPythonChartWithPanelsRecording(
              frames,
              primaryChart.name,
              secondaryLists,
              maps,
            );
            finish({
              recording: built.recording,
              execution: built.execution,
              visualizationKind: 'chart',
              hasSecondaryPanels: built.hasSecondaryPanels,
              stackSnapshots: null,
              output,
              error: null,
            });
            return;
          }

          // 3. Real vertical Stack, Call Stack (Hanoi/Factorial), Queue, Maps, or Scalar state
          const built = buildPythonFallbackRecording(frames, lists, maps, language);
          finish({
            recording: built.recording,
            execution: built.execution,
            visualizationKind: 'array2d',
            hasSecondaryPanels: built.hasSecondaryPanels,
            stackSnapshots: built.stackSnapshots,
            output,
            error: null,
          });
        } catch (error) {
          finish({
            recording: null,
            execution: [],
            visualizationKind: 'chart',
            hasSecondaryPanels: false,
            stackSnapshots: null,
            output: response.output ?? [],
            error: {
              message:
                language === 'fa'
                  ? `خطا هنگام ساخت اجرای تصویری: ${error instanceof Error ? error.message : String(error)}`
                  : `Could not build the visualization: ${error instanceof Error ? error.message : String(error)}`,
              line: null,
            },
          });
        }
        return;
      }

      if (response.type === 'error') {
        finish({
          recording: null,
          execution: [],
          visualizationKind: 'chart',
          hasSecondaryPanels: false,
          stackSnapshots: null,
          output: [],
          error: {
            message:
              response.error?.message ??
              (language === 'fa' ? 'اجرای Python با خطا متوقف شد.' : 'Python execution failed.'),
            line: response.error?.line ?? null,
          },
        });
      }
    };

    const onError = (): void => {
      finish({
        recording: null,
        execution: [],
        visualizationKind: 'chart',
        hasSecondaryPanels: false,
        stackSnapshots: null,
        output: [],
        error: {
          message:
            language === 'fa'
              ? 'ارتباط با Python runtime برقرار نشد.'
              : 'Could not communicate with the Python runtime.',
          line: null,
        },
      });
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    worker.postMessage({
      type: 'run',
      code,
      maxTraceSteps: MAX_TRACE_STEPS,
      language,
    });
  });
}

export { CHART_METADATA_ENTRY, ARRAY2D_METADATA_ENTRY, GRAPH_METADATA_ENTRY };