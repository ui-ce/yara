import {
  Array2DInitParams,
  Array2dRecorder,
  ChartInitParams,
  ChartRecorder,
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

export interface NlRunResult extends CustomRunResult {
  output: string[];
  returnValue: NlValue | null;
  steps: number;
}

const MAX_ENGINE_STEPS = 10_000;
const MAX_TRACE_EVENTS = 4_000;
const MAX_VISIBLE_CELLS = 30;

function hasOwn(obj: Record<string, NlValue>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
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

function pickFromScope(events: TraceEvent[]): string | null {
  const arrayNames = new Set<string>();
  const orderedNames: string[] = [];

  for (const event of events) {
    for (const key of Object.keys(event.env)) {
      if (Array.isArray(event.env[key]) && !arrayNames.has(key)) {
        arrayNames.add(key);
        orderedNames.push(key);
      }
    }
  }

  for (const event of events) {
    const action = event.action;
    if (action.type === 'push' || action.type === 'pop') {
      if (arrayNames.has(action.list)) {
        return action.list;
      }
    } else if (action.type === 'swap') {
      const a = extractBaseVar(action.a);
      if (arrayNames.has(a)) {
        return a;
      }
      const b = extractBaseVar(action.b);
      if (arrayNames.has(b)) {
        return b;
      }
    } else if (action.type === 'assign' && action.target.includes('[')) {
      const base = extractBaseVar(action.target);
      if (arrayNames.has(base)) {
        return base;
      }
    }
  }

  for (const name of orderedNames) {
    for (const event of events) {
      if (!hasOwn(event.env, name)) {
        continue;
      }
      const val = event.env[name];
      if (Array.isArray(val) && val.length > 0 && val.every(isFiniteNumber)) {
        return name;
      }
    }
  }

  return orderedNames[0] ?? null;
}

function pickTrackedListName(events: TraceEvent[]): string | null {
  const topLevel = events.filter((event) => event.depth === 0);
  return pickFromScope(topLevel) ?? pickFromScope(events);
}

function detectNlVisualizationKind(
  events: TraceEvent[],
  trackedName: string | null,
): VisualizationKind {
  if (!trackedName) {
    return 'chart';
  }

  let firstLength: number | null = null;

  for (const event of events) {
    const action = event.action;
    if (
      (action.type === 'push' || action.type === 'pop') &&
      action.list === trackedName
    ) {
      return 'array2d';
    }
    if (action.type === 'delete' && action.target === trackedName) {
      return 'array2d';
    }

    if (!hasOwn(event.env, trackedName)) {
      continue;
    }
    const val = event.env[trackedName];
    if (!Array.isArray(val)) {
      continue;
    }

    if (val.some((item) => !isFiniteNumber(item))) {
      return 'array2d';
    }

    if (firstLength === null) {
      firstLength = val.length;
    } else if (val.length !== firstLength) {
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

function buildNlChartRecording(
  events: TraceEvent[],
  trackedName: string | null,
): { recording: Recording; execution: PythonExecutionFrame[] } {
  const recorderEngine = new RecorderEngine();

  recorderEngine.beginGroup();
  const chartInitParams: ChartInitParams = {
    name: trackedName ?? 'Array',
    values: [],
  };
  const chartRecorder = new ChartRecorder(recorderEngine, chartInitParams, 'Array');
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  let previousArray: number[] = [];
  let hasSeenTracked = false;

  for (const event of events) {
    let currentArray = previousArray;

    if (trackedName && hasOwn(event.env, trackedName)) {
      const val = event.env[trackedName];
      if (Array.isArray(val)) {
        hasSeenTracked = true;
        currentArray = val.filter(isFiniteNumber).slice(0, MAX_VISIBLE_CELLS);
      }
    } else if (
      trackedName &&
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

      if (trackedName && action.type === 'swap') {
        const idxA = extractListIndex(action.a, trackedName);
        const idxB = extractListIndex(action.b, trackedName);
        if (idxA !== null && idxB !== null) {
          indices = (idxA === idxB ? [idxA] : [idxA, idxB]).filter(
            (idx) => idx >= 0 && idx < currentArray.length,
          );
          if (indices.length > 0) {
            changeType = 'swap';
          }
        }
      } else if (trackedName && action.type === 'assign') {
        const idx = extractListIndex(action.target, trackedName);
        if (idx !== null && idx >= 0 && idx < currentArray.length) {
          indices = [idx];
          changeType = 'active';
        }
      }

      if (indices.length === 0) {
        indices = changedIndices(previousArray, currentArray, (a, b) => a === b);
        if (indices.length > 0) {
          changeType = 'active';
        }
      }

      if (currentArray.length > 0) {
        chartRecorder.setCells({
          startIndex: 0,
          values: currentArray.map(toEntry),
        });
      }
    } else {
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
      const tag = changeType === 'swap' ? 'swap' : 'active';
      for (const index of indices) {
        chartRecorder.setCellsHighlight({
          startIndex: index,
          endIndex: index,
          highlightTags: [tag],
        });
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

  if (trackedName && previousArray.length > 1 && isNonDecreasing(previousArray)) {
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

  return { recording: recorderEngine.getRecording(), execution };
}

function buildNlArray2dRecording(
  events: TraceEvent[],
  trackedName: string | null,
): { recording: Recording; execution: PythonExecutionFrame[] } {
  const recorderEngine = new RecorderEngine();

  recorderEngine.beginGroup();
  const array2DInitParam: Array2DInitParams = {
    name: trackedName ?? 'List',
    values: [[]],
  };
  const stackRecorder = new Array2dRecorder(recorderEngine, array2DInitParam, 'Array');
  recorderEngine.endGroup();

  const execution: PythonExecutionFrame[] = [
    { line: null, variables: {}, array: [], changedIndices: [], changeType: 'none' },
  ];

  let previousCells: string[] = [];
  let hasSeenTracked = false;

  for (const event of events) {
    let currentCells = previousCells;
    let numericSnapshot: number[] = [];

    if (trackedName && hasOwn(event.env, trackedName)) {
      const val = event.env[trackedName];
      if (Array.isArray(val)) {
        hasSeenTracked = true;
        const sliced = val.slice(0, MAX_VISIBLE_CELLS);
        currentCells = sliced.map(formatCellValue);
        numericSnapshot = sliced.filter(isFiniteNumber);
      }
    } else if (
      trackedName &&
      hasSeenTracked &&
      event.action.type === 'delete' &&
      event.action.target === trackedName
    ) {
      currentCells = [];
    }

    recorderEngine.beginGroup();
    if (previousCells.length > 0) {
      stackRecorder.clearCellsHighlight({
        rowIndex: 0,
        startIndex: 0,
        endIndex: previousCells.length - 1,
      });
    }

    let indices: number[] = [];
    let changeType: PythonExecutionFrame['changeType'] = 'none';

    if (currentCells.length === previousCells.length) {
      indices = changedIndices(previousCells, currentCells, (a, b) => a === b);
      changeType = indices.length > 0 ? 'active' : 'none';
      if (currentCells.length > 0) {
        stackRecorder.setCells({
          rowIndex: 0,
          startIndex: 0,
          values: currentCells,
        });
      }
    } else {
      const change = detectLengthChange(previousCells, currentCells, (a, b) => a === b);
      switch (change.kind) {
        case 'append':
          stackRecorder.pushCells({ rowIndex: 0, values: change.values });
          indices = change.values.map((_, i) => previousCells.length + i);
          changeType = 'active';
          break;
        case 'prepend':
          stackRecorder.unshiftCells({ rowIndex: 0, values: change.values });
          indices = change.values.map((_, i) => i);
          changeType = 'active';
          break;
        case 'truncateEnd':
          stackRecorder.popCells({ rowIndex: 0, count: change.count });
          break;
        case 'truncateStart':
          stackRecorder.shiftCells({ rowIndex: 0, count: change.count });
          break;
        case 'rebuild':
          if (previousCells.length > 0) {
            stackRecorder.popCells({ rowIndex: 0, count: previousCells.length });
          }
          if (currentCells.length > 0) {
            stackRecorder.pushCells({ rowIndex: 0, values: currentCells });
          }
          break;
        case 'none':
          break;
      }
    }

    if (indices.length > 0) {
      for (const index of indices) {
        stackRecorder.setCellsHighlight({
          rowIndex: 0,
          startIndex: index,
          endIndex: index,
          highlightTags: ['active'],
        });
      }
    }

    recorderEngine.endGroup();

    execution.push({
      line: event.line,
      variables: event.env,
      array: numericSnapshot,
      changedIndices: indices,
      changeType,
    });

    previousCells = [...currentCells];
  }

  return { recording: recorderEngine.getRecording(), execution };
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
    const trackedName = pickTrackedListName(events);
    const kind = detectNlVisualizationKind(events, trackedName);
    const built =
      kind === 'array2d'
        ? buildNlArray2dRecording(events, trackedName)
        : buildNlChartRecording(events, trackedName);

    return {
      recording: built.recording,
      execution: built.execution,
      visualizationKind: kind,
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
