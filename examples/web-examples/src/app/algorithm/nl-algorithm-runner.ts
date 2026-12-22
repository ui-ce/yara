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
import type { NlValue, TraceEvent } from '../core/models/nl-engine.model';
import type { WasmNlEngineService } from '../core/services/wasm-nl-engine.service';
import type {
  CustomRunResult,
  PythonExecutionFrame,
  VisualizationKind,
} from './custom-algorithm-runner';

export interface NlStackFrameItem {
  id: number;
  label: string;
}

export interface NlStackSnapshot {
  opId: number;
  title: string;
  frames: NlStackFrameItem[];
  op: 'idle' | 'push' | 'pop';
  opLabel: string | null;
  poppedLabel: string | null;
  output: string[];
  justPrinted: boolean;
}

export interface NlRunResult extends CustomRunResult {
  output: string[];
  returnValue: NlValue | null;
  steps: number;
  hasSecondaryPanels: boolean;
  stackSnapshots: NlStackSnapshot[] | null;
}

const MAX_ENGINE_STEPS = 10_000;
const MAX_TRACE_EVENTS = 4_000;
const MAX_VISIBLE_CELLS = 30;
const MAX_SECONDARY_PANELS = 3;

const INDEX_VAR_PATTERN =
  /^(i|j|k|l|r|low|high|lo|hi|left|right|mid|middle|idx|index|pos|ptr|start|end|min_idx|max_idx|pivot|found)$/;

function hasOwn(obj: Record<string, NlValue>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPlainMap(value: unknown): value is Record<string, NlValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitiveNodeId(value: unknown): value is string | number {
  return (
    (typeof value === 'string' && value.length > 0 && value.length <= 24) ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function isNonDecreasing(values: number[]): boolean {
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < values[i - 1]) {
      return false;
    }
  }
  return true;
}

function formatCellValue(value: NlValue): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

function formatMapEntries(map: Record<string, NlValue>): string[] {
  return Object.entries(map)
    .slice(0, MAX_VISIBLE_CELLS)
    .map(([k, v]) => `${k} → ${formatCellValue(v)}`);
}

function extractBaseVar(target: string): string {
  const bracket = target.indexOf('[');
  return bracket === -1 ? target : target.slice(0, bracket);
}

function extractListIndex(target: string, listName: string): number | null {
  const prefix = `${listName}[`;
  if (!target.startsWith(prefix) || !target.endsWith(']')) {
    return null;
  }
  const inner = target.slice(prefix.length, -1);
  return /^\d+$/.test(inner) ? Number(inner) : null;
}

function extractBracketKey(target: string): string | null {
  const open = target.indexOf('[');
  const close = target.lastIndexOf(']');
  if (open === -1 || close <= open + 1) {
    return null;
  }
  return target.slice(open + 1, close).replace(/^['"]|['"]$/g, '');
}

type LengthChangeOp<T> =
  | { kind: 'none' }
  | { kind: 'append'; values: T[] }
  | { kind: 'prepend'; values: T[] }
  | { kind: 'truncateEnd'; count: number }
  | { kind: 'truncateStart'; count: number }
  | { kind: 'rebuild' };

function detectLengthChange<T>(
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

function changedIndices<T>(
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
      indices = explicitIndices ?? changedIndices(this.prev, next, (a, b) => a === b);
      if (next.length > 0) {
        this.recorder.setCells({
          rowIndex: 0,
          startIndex: 0,
          values: next,
        });
      }
    } else {
      const change = detectLengthChange(this.prev, next, (a, b) => a === b);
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
            changedIndices(this.prev, next, (a, b) => a === b).filter((idx) => idx < next.length);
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

interface DetectedGraph {
  varName: string;
  nodes: string[];
  edges: Array<{ id: string; source: string; target: string }>;
  edgeLookup: Map<string, string>;
  isDirected: boolean;
}

function extractNeighbors(val: NlValue): string[] | null {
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

function isAdjacencyMap(value: NlValue): boolean {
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

function detectGraphVariable(events: TraceEvent[]): DetectedGraph | null {
  const candidates = new Set<string>();

  for (const event of events) {
    if (event.depth !== 0) {
      continue;
    }
    for (const [key, value] of Object.entries(event.env)) {
      if (isAdjacencyMap(value)) {
        candidates.add(key);
      }
    }
  }

  if (candidates.size === 0) {
    for (const event of events) {
      for (const [key, value] of Object.entries(event.env)) {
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

  for (const event of events) {
    if (!hasOwn(event.env, varName)) {
      continue;
    }
    const raw = event.env[varName];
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

function buildNlGraphRecording(
  events: TraceEvent[],
  graph: DetectedGraph,
): { recording: Recording; execution: PythonExecutionFrame[]; hasSecondaryPanels: boolean } {
  const recorderEngine = new RecorderEngine();
  const nodeSet = new Set(graph.nodes);

  const listNames: string[] = [];
  const poppedLists = new Set<string>();
  const visitedMapNames = new Set<string>();

  for (const event of events) {
    if (event.action.type === 'pop') {
      poppedLists.add(event.action.list);
    }
    if (event.depth !== 0) {
      continue;
    }
    for (const [key, val] of Object.entries(event.env)) {
      if (key === graph.varName) {
        continue;
      }
      if (Array.isArray(val) && !listNames.includes(key)) {
        listNames.push(key);
      } else if (isPlainMap(val) && !isAdjacencyMap(val)) {
        const keys = Object.keys(val);
        if (keys.some((k) => nodeSet.has(k))) {
          visitedMapNames.add(key);
        }
      }
    }
  }

  const frontierLists = new Set<string>(
    listNames.filter(
      (name) => poppedLists.has(name) || /^(q|queue|stack|st|frontier|open)$/i.test(name),
    ),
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
  const graphRecorder = new GraphRecorder(recorderEngine, graphInitParam, `nl-graph-${graph.varName}`);

  const auxTrackers = new Map<string, ArrayPanelTracker>();
  for (const listName of visibleAuxLists) {
    auxTrackers.set(listName, new ArrayPanelTracker(recorderEngine, listName, `nl-aux-${listName}`));
  }
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  const discoveredEdges = new Set<string>();
  let activeSource: string | null = null;

  for (const event of events) {
    recorderEngine.beginGroup();

    graphRecorder.clearAllNodesHighlight({});
    graphRecorder.clearAllEdgesHighlight({});

    let currentNode: string | null = null;
    let comparingEdge: string | null = null;

    if (event.action.type === 'pop' && isPrimitiveNodeId(event.action.value)) {
      const id = String(event.action.value);
      if (nodeSet.has(id)) {
        currentNode = id;
        activeSource = id;
      }
    } else if (event.action.type === 'loop_iter' && isPrimitiveNodeId(event.action.value)) {
      const id = String(event.action.value);
      if (nodeSet.has(id)) {
        currentNode = id;
        if (activeSource && activeSource !== id) {
          const eid = graph.edgeLookup.get(`${activeSource}->${id}`);
          if (eid) {
            comparingEdge = eid;
          }
        }
      }
    } else if (event.action.type === 'assign') {
      const base = extractBaseVar(event.action.target);
      if (visitedMapNames.has(base)) {
        const key = extractBracketKey(event.action.target);
        if (key && nodeSet.has(key)) {
          currentNode = key;
          if (activeSource) {
            const eid = graph.edgeLookup.get(`${activeSource}->${key}`);
            if (eid) {
              discoveredEdges.add(eid);
            }
          }
        }
      } else if (
        /^(u|curr|current|node|start|src)$/i.test(base) &&
        isPrimitiveNodeId(event.action.value)
      ) {
        const id = String(event.action.value);
        if (nodeSet.has(id)) {
          currentNode = id;
          activeSource = id;
        }
      }
    } else if (event.action.type === 'push' && isPrimitiveNodeId(event.action.value)) {
      const id = String(event.action.value);
      if (nodeSet.has(id)) {
        if (frontierLists.has(event.action.list) && activeSource) {
          const eid = graph.edgeLookup.get(`${activeSource}->${id}`);
          if (eid) {
            discoveredEdges.add(eid);
          }
        }
        currentNode = id;
      }
    }

    const visitedNodes = new Set<string>();
    const frontierNodes = new Set<string>();
    const closedNodes = new Set<string>();

    for (const mapName of visitedMapNames) {
      const m = event.env[mapName];
      if (isPlainMap(m)) {
        for (const [k, v] of Object.entries(m)) {
          if (nodeSet.has(k) && Boolean(v)) {
            visitedNodes.add(k);
          }
        }
      }
    }

    for (const listName of frontierLists) {
      const arr = event.env[listName];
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
      const arr = event.env[listName];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const id = String(item);
          if (nodeSet.has(id)) {
            closedNodes.add(id);
          }
        }
      }
    }

    for (const id of graph.nodes) {
      let tag: string | null = null;
      if (id === currentNode && event.action.type !== 'print' && event.action.type !== 'return') {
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
      const val = event.env[listName];
      const cells = Array.isArray(val) ? val.map(formatCellValue) : [];
      const tag = processedLists.has(listName) ? 'sorted' : 'active';
      tracker.update(cells, undefined, tag);
    }

    recorderEngine.endGroup();

    execution.push({
      line: event.line,
      variables: event.env,
      array: [],
      changedIndices: [],
      changeType: currentNode ? 'active' : 'none',
    });
  }

  return {
    recording: recorderEngine.getRecording(),
    execution,
    hasSecondaryPanels: auxTrackers.size > 0,
  };
}

interface ListStats {
  name: string;
  allNumeric: boolean;
  initialLen: number;
  maxLen: number;
  hasSwapOrIndexedAssign: boolean;
  hasPop: boolean;
}

function collectTopLevelStructures(events: TraceEvent[]): {
  lists: ListStats[];
  maps: string[];
} {
  const listMap = new Map<string, ListStats>();
  const maps: string[] = [];

  const scopeEvents = events.some((e) => e.depth === 0)
    ? events.filter((e) => e.depth === 0)
    : events;

  for (const event of scopeEvents) {
    for (const [key, val] of Object.entries(event.env)) {
      if (Array.isArray(val)) {
        const numericNow = val.every(isFiniteNumber);
        const existing = listMap.get(key);
        if (!existing) {
          listMap.set(key, {
            name: key,
            allNumeric: numericNow,
            initialLen: val.length,
            maxLen: val.length,
            hasSwapOrIndexedAssign: false,
            hasPop: false,
          });
        } else {
          if (!numericNow) {
            existing.allNumeric = false;
          }
          if (val.length > existing.maxLen) {
            existing.maxLen = val.length;
          }
        }
      } else if (isPlainMap(val) && !maps.includes(key)) {
        maps.push(key);
      }
    }

    const action = event.action;
    if (action.type === 'swap') {
      const a = listMap.get(extractBaseVar(action.a));
      const b = listMap.get(extractBaseVar(action.b));
      if (a) a.hasSwapOrIndexedAssign = true;
      if (b) b.hasSwapOrIndexedAssign = true;
    } else if (action.type === 'assign' && action.target.includes('[')) {
      const targetList = listMap.get(extractBaseVar(action.target));
      if (targetList) targetList.hasSwapOrIndexedAssign = true;
    } else if (action.type === 'pop') {
      const popped = listMap.get(action.list);
      if (popped) popped.hasPop = true;
    }
  }

  return { lists: Array.from(listMap.values()), maps };
}

function pickPrimaryChartList(lists: ListStats[]): ListStats | null {
  const numericLists = lists.filter((l) => l.allNumeric && l.maxLen > 0 && !l.hasPop);
  if (numericLists.length === 0) {
    return null;
  }

  const mutated = numericLists.find((l) => l.hasSwapOrIndexedAssign);
  if (mutated) {
    return mutated;
  }

  const nonEmptyStart = numericLists.filter((l) => l.initialLen > 0);
  if (nonEmptyStart.length > 0) {
    return nonEmptyStart.sort((a, b) => b.maxLen - a.maxLen)[0];
  }

  return numericLists.sort((a, b) => b.maxLen - a.maxLen)[0];
}

function detectPointerHighlight(
  event: TraceEvent,
  arrayLength: number,
): { indices: number[]; changeType: PythonExecutionFrame['changeType'] } {
  if (arrayLength <= 0) {
    return { indices: [], changeType: 'none' };
  }

  const action = event.action;
  if (action.type === 'loop_iter' && INDEX_VAR_PATTERN.test(action.var)) {
    if (isFiniteNumber(action.value) && Number.isInteger(action.value)) {
      if (action.value >= 0 && action.value < arrayLength) {
        return { indices: [action.value], changeType: 'active' };
      }
    }
  }

  if (action.type === 'assign' && !action.target.includes('[')) {
    if (INDEX_VAR_PATTERN.test(action.target)) {
      if (isFiniteNumber(action.value) && Number.isInteger(action.value)) {
        if (action.value >= 0 && action.value < arrayLength) {
          return {
            indices: [action.value],
            changeType: action.target === 'found' ? 'sorted' : 'active',
          };
        }
      }
    }
  }

  return { indices: [], changeType: 'none' };
}

function buildNlChartWithPanelsRecording(
  events: TraceEvent[],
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
  const chartRecorder = new ChartRecorder(recorderEngine, chartInitParams, `nl-chart-${trackedName}`);

  const secondaryTrackers = new Map<string, { kind: 'list' | 'map'; tracker: ArrayPanelTracker }>();
  for (const spec of secondarySpecs) {
    secondaryTrackers.set(spec.name, {
      kind: spec.kind,
      tracker: new ArrayPanelTracker(recorderEngine, spec.name, `nl-sec-${spec.name}`),
    });
  }
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  let previousArray: number[] = [];
  let hasSeenTracked = false;
  let arrayEverMutated = false;

  for (const event of events) {
    let currentArray = previousArray;

    if (hasOwn(event.env, trackedName)) {
      const val = event.env[trackedName];
      if (Array.isArray(val)) {
        hasSeenTracked = true;
        currentArray = val.filter(isFiniteNumber).slice(0, MAX_VISIBLE_CELLS);
      }
    } else if (
      hasSeenTracked &&
      event.action.type === 'delete' &&
      event.action.target === trackedName
    ) {
      currentArray = [];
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
      const action = event.action;

      if (action.type === 'swap') {
        const idxA = extractListIndex(action.a, trackedName);
        const idxB = extractListIndex(action.b, trackedName);
        if (idxA !== null && idxB !== null) {
          indices = (idxA === idxB ? [idxA] : [idxA, idxB]).filter(
            (idx) => idx >= 0 && idx < currentArray.length,
          );
          if (indices.length > 0) {
            changeType = 'swap';
            arrayEverMutated = true;
          }
        }
      } else if (action.type === 'assign') {
        const idx = extractListIndex(action.target, trackedName);
        if (idx !== null && idx >= 0 && idx < currentArray.length) {
          indices = [idx];
          changeType = 'active';
          arrayEverMutated = true;
        }
      }

      if (indices.length === 0) {
        indices = changedIndices(previousArray, currentArray, (a, b) => a === b);
        if (indices.length > 0) {
          changeType = 'active';
          arrayEverMutated = true;
        }
      }

      if (indices.length === 0) {
        const pointer = detectPointerHighlight(event, currentArray.length);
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
      const change = detectLengthChange(previousArray, currentArray, (a, b) => a === b);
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
      const rawVal = event.env[name];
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
      line: event.line,
      variables: event.env,
      array: [...currentArray],
      changedIndices: indices,
      changeType,
    });

    previousArray = [...currentArray];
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

function buildNlArray2dFallbackRecording(
  events: TraceEvent[],
  lists: ListStats[],
  maps: string[],
  language: Language,
): {
  recording: Recording;
  execution: PythonExecutionFrame[];
  hasSecondaryPanels: boolean;
  stackSnapshots: NlStackSnapshot[] | null;
} {
  const recorderEngine = new RecorderEngine();
  const hasCalls = events.some((e) => e.action.type === 'call');
  const hasPrints = events.some((e) => e.action.type === 'print');
  const hasStructuredVars = lists.length > 0 || maps.length > 0;

  const isPureStackList =
    lists.length === 1 &&
    maps.length === 0 &&
    lists[0].hasPop &&
    events.every(
      (e) => e.action.type !== 'pop' || e.action.list !== lists[0].name || !e.action.from_front,
    );

  const useRealStackView = (!hasStructuredVars && hasCalls) || isPureStackList;
  const stackTitle = isPureStackList
    ? lists[0].name
    : language === 'fa'
      ? 'پشته فراخوانی (Call Stack)'
      : 'Call Stack';

  recorderEngine.beginGroup();

  const varTrackers = new Map<string, { kind: 'list' | 'map'; tracker: ArrayPanelTracker }>();
  let callStackTracker: ArrayPanelTracker | null = null;
  let outputTracker: ArrayPanelTracker | null = null;
  let stateTracker: ArrayPanelTracker | null = null;

  if (hasStructuredVars) {
    const specs: Array<{ name: string; kind: 'list' | 'map' }> = [
      ...lists.map((l) => ({ name: l.name, kind: 'list' as const })),
      ...maps.map((name) => ({ name, kind: 'map' as const })),
    ].slice(0, MAX_SECONDARY_PANELS + 1);

    for (const spec of specs) {
      varTrackers.set(spec.name, {
        kind: spec.kind,
        tracker: new ArrayPanelTracker(recorderEngine, spec.name, `nl-arr-${spec.name}`),
      });
    }
  } else if (hasCalls) {
    callStackTracker = new ArrayPanelTracker(recorderEngine, stackTitle, 'nl-call-stack');
    if (hasPrints) {
      outputTracker = new ArrayPanelTracker(
        recorderEngine,
        language === 'fa' ? 'خروجی (Output)' : 'Output',
        'nl-output-trace',
      );
    }
  } else {
    stateTracker = new ArrayPanelTracker(
      recorderEngine,
      language === 'fa' ? 'وضعیت متغیرها' : 'Variables State',
      'nl-state-trace',
    );
    if (hasPrints) {
      outputTracker = new ArrayPanelTracker(
        recorderEngine,
        language === 'fa' ? 'خروجی (Output)' : 'Output',
        'nl-output-trace',
      );
    }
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

  const callStack: string[] = [];
  const stackItems: NlStackFrameItem[] = [];
  const printedLines: string[] = [];
  let nextFrameId = 1;
  let opCounter = 1;

  for (const event of events) {
    recorderEngine.beginGroup();
    let changed = false;

    let snapOp: 'idle' | 'push' | 'pop' = 'idle';
    let snapOpLabel: string | null = null;
    let snapPoppedLabel: string | null = null;
    let justPrinted = false;

    if (event.action.type === 'print') {
      printedLines.push(event.action.text);
      justPrinted = true;
    }

    if (hasStructuredVars) {
      for (const [name, entry] of varTrackers.entries()) {
        const raw = event.env[name];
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
        if (event.action.type === 'push' && event.action.list === listName) {
          const label = formatCellValue(event.action.value);
          stackItems.push({ id: nextFrameId++, label });
          snapOp = 'push';
          snapOpLabel = `push ${label}`;
          changed = true;
        } else if (event.action.type === 'pop' && event.action.list === listName) {
          stackItems.pop();
          const label = formatCellValue(event.action.value);
          snapOp = 'pop';
          snapPoppedLabel = label;
          snapOpLabel = `pop ${label}`;
          changed = true;
        } else {
          const raw = event.env[listName];
          if (Array.isArray(raw)) {
            const labels = raw.slice(0, MAX_VISIBLE_CELLS).map(formatCellValue);
            const same =
              labels.length === stackItems.length &&
              labels.every((lbl, i) => lbl === stackItems[i].label);
            if (!same) {
              stackItems.length = 0;
              for (const lbl of labels) {
                stackItems.push({ id: nextFrameId++, label: lbl });
              }
            }
          }
        }
      }
    } else {
      if (callStackTracker) {
        let stackTag: 'active' | 'sorted' = 'active';
        let highlightTop: number[] | undefined;

        if (event.action.type === 'call') {
          const argsText = event.action.args.map(formatCellValue).join(', ');
          const label = `${event.action.name}(${argsText})`;
          callStack.push(label);
          stackItems.push({ id: nextFrameId++, label });
          highlightTop = [callStack.length - 1];
          snapOp = 'push';
          snapOpLabel = `push ${label}`;
          changed = true;
        } else if (event.action.type === 'return') {
          const poppedFrame = stackItems.pop();
          if (callStack.length > 0) {
            callStack.pop();
          }
          if (callStack.length > 0) {
            highlightTop = [callStack.length - 1];
            stackTag = 'sorted';
          }
          const retSuffix =
            event.action.value !== null ? ` → ${formatCellValue(event.action.value)}` : '';
          snapPoppedLabel = poppedFrame
            ? `${poppedFrame.label}${retSuffix}`
            : retSuffix
              ? `return${retSuffix}`
              : null;
          snapOp = 'pop';
          snapOpLabel = snapPoppedLabel ? `pop ${snapPoppedLabel}` : 'pop';
          changed = true;
        } else if (event.action.type === 'print') {
          snapOpLabel = `print ${event.action.text}`;
          changed = true;
        }

        callStackTracker.update(callStack, highlightTop, stackTag);
      }

      if (stateTracker) {
        const entries = Object.entries(event.env)
          .slice(0, MAX_VISIBLE_CELLS)
          .map(([k, v]) => `${k} = ${formatCellValue(v)}`);
        const idx = stateTracker.update(entries, undefined, 'active');
        if (idx.length > 0) {
          changed = true;
        }
      }

      if (outputTracker) {
        const visible = printedLines.slice(-MAX_VISIBLE_CELLS);
        if (justPrinted) {
          changed = true;
          outputTracker.update(visible, [visible.length - 1], 'sorted');
        } else {
          outputTracker.update(visible, [], 'sorted');
        }
      }
    }

    recorderEngine.endGroup();

    execution.push({
      line: event.line,
      variables: event.env,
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
        output: printedLines.slice(-MAX_VISIBLE_CELLS),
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

export async function runNlAlgorithm(
  engine: WasmNlEngineService,
  userCode: string,
  language: Language = 'en',
): Promise<NlRunResult> {
  const code = userCode.replace(/\r\n/g, '\n');

  if (!code.trim()) {
    return {
      recording: null,
      execution: [],
      visualizationKind: 'chart',
      hasSecondaryPanels: false,
      stackSnapshots: null,
      output: [],
      returnValue: null,
      steps: 0,
      error: {
        message: language === 'fa' ? 'کد نمی‌تواند خالی باشد.' : 'Code cannot be empty.',
        line: null,
      },
    };
  }

  const response = await engine.run(code, {
    trace: true,
    maxSteps: MAX_ENGINE_STEPS,
  });

  if (response.status === 'err') {
    return {
      recording: null,
      execution: [],
      visualizationKind: 'chart',
      hasSecondaryPanels: false,
      stackSnapshots: null,
      output: [],
      returnValue: null,
      steps: 0,
      error: {
        message: response.error.message,
        line: response.error.line,
      },
    };
  }

  try {
    const events = response.result.trace.slice(0, MAX_TRACE_EVENTS);

    const detectedGraph = detectGraphVariable(events);
    if (detectedGraph) {
      const built = buildNlGraphRecording(events, detectedGraph);
      return {
        recording: built.recording,
        execution: built.execution,
        visualizationKind: 'graph',
        hasSecondaryPanels: built.hasSecondaryPanels,
        stackSnapshots: null,
        output: response.result.output,
        returnValue: response.result.return_value,
        steps: response.result.steps,
        error: null,
      };
    }

    const { lists, maps } = collectTopLevelStructures(events);
    const primaryChart = pickPrimaryChartList(lists);

    if (primaryChart) {
      const secondaryLists = lists
        .filter((l) => l.name !== primaryChart.name)
        .map((l) => l.name);
      const built = buildNlChartWithPanelsRecording(
        events,
        primaryChart.name,
        secondaryLists,
        maps,
      );
      return {
        recording: built.recording,
        execution: built.execution,
        visualizationKind: 'chart',
        hasSecondaryPanels: built.hasSecondaryPanels,
        stackSnapshots: null,
        output: response.result.output,
        returnValue: response.result.return_value,
        steps: response.result.steps,
        error: null,
      };
    }

    const built = buildNlArray2dFallbackRecording(events, lists, maps, language);
    return {
      recording: built.recording,
      execution: built.execution,
      visualizationKind: 'array2d',
      hasSecondaryPanels: built.hasSecondaryPanels,
      stackSnapshots: built.stackSnapshots,
      output: response.result.output,
      returnValue: response.result.return_value,
      steps: response.result.steps,
      error: null,
    };
  } catch (error) {
    return {
      recording: null,
      execution: [],
      visualizationKind: 'chart',
      hasSecondaryPanels: false,
      stackSnapshots: null,
      output: response.result.output,
      returnValue: response.result.return_value,
      steps: response.result.steps,
      error: {
        message:
          language === 'fa'
            ? `خطا هنگام ساخت اجرای تصویری: ${error instanceof Error ? error.message : String(error)}`
            : `Could not build the visualization: ${error instanceof Error ? error.message : String(error)}`,
        line: null,
      },
    };
  }
}
