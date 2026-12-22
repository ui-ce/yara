export type NlValue =
  | number
  | boolean
  | string
  | NlValue[]
  | { [key: string]: NlValue };

export type TraceAction =
  | { type: 'assign'; target: string; value: NlValue }
  | { type: 'swap'; a: string; b: string }
  | { type: 'push'; list: string; value: NlValue }
  | {
      type: 'pop';
      list: string;
      from_front: boolean;
      value: NlValue;
      into: string | null;
    }
  | { type: 'delete'; target: string }
  | { type: 'loop_iter'; var: string; value: NlValue }
  | { type: 'print'; text: string }
  | { type: 'call'; name: string; args: NlValue[] }
  | { type: 'return'; name: string | null; value: NlValue | null };

export interface TraceEvent {
  step: number;
  line: number;
  depth: number;
  action: TraceAction;
  env: Record<string, NlValue>;
}

export interface RunResult {
  output: string[];
  return_value: NlValue | null;
  env: Record<string, NlValue>;
  steps: number;
  trace: TraceEvent[];
}

export interface EngineError {
  kind: 'parse' | 'runtime';
  message: string;
  line: number | null;
}

export interface RunNlOptions {
  trace?: boolean;
  maxSteps?: number;
  maxCallDepth?: number;
}

export type WasmResponse =
  | { status: 'ok'; result: RunResult }
  | { status: 'err'; error: EngineError };
