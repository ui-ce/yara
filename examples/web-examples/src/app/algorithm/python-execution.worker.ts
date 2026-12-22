import { loadPyodide, version as pyodideVersion } from 'pyodide';

interface RunRequest {
  type: 'run';
  code: string;
  maxTraceSteps: number;
  language: 'fa' | 'en';
}

interface TraceFrame {
  line: number | null;
  variables: Record<string, unknown>;
  array: number[];
  depth?: number;
  action?: 'line' | 'call' | 'return';
  actionLabel?: string | null;
  returnValue?: unknown;
  output?: string[];
}

interface WorkerResult {
  type: 'result' | 'error';
  frames?: TraceFrame[];
  output?: string[];
  error?: {
    message: string;
    line: number | null;
  };
}

const FILENAME = 'custom_algorithm.py';

const pyodideReady = loadPyodide({
  indexURL: `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/`,
});

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<RunRequest>) => void) | null;
  postMessage: (message: WorkerResult) => void;
};

function extractLine(message: string): number | null {
  const matches = [...message.matchAll(/line (\d+)/g)];
  return matches.length > 0 ? Number(matches[matches.length - 1][1]) : null;
}

function normalizeError(
  error: unknown,
  language: 'fa' | 'en',
): { message: string; line: number | null } {
  const raw = error instanceof Error ? error.message : String(error);
  const line = extractLine(raw);

  return {
    message:
      language === 'fa'
        ? /SyntaxError/.test(raw)
          ? `خطای نحوی Python: ${raw}`
          : `خطا در اجرای Python: ${raw}`
        : /SyntaxError/.test(raw)
          ? `Python syntax error: ${raw}`
          : `Python execution error: ${raw}`,
    line,
  };
}

const executionScript = `
import sys
import json
import math
import copy
import traceback
import re

FILENAME = "custom_algorithm.py"
frames = []
frame_state = {}
call_stack = []
trace_steps = 0
tracked_array = None
_runner_output = ""


class _CaptureOut:
    def __init__(self):
        self.lines = []
        self._buf = ""

    def write(self, text):
        self._buf += str(text)
        while "\\n" in self._buf:
            line, self._buf = self._buf.split("\\n", 1)
            self.lines.append(line)

    def flush(self):
        if self._buf:
            self.lines.append(self._buf)
            self._buf = ""


_cap = _CaptureOut()


def safe_value(value, depth=0):
    if depth > 3:
        return repr(value)

    if value is None or isinstance(value, (str, bool, int)):
        return value

    if isinstance(value, float):
        return value if math.isfinite(value) else repr(value)

    if isinstance(value, (list, tuple)):
        return [safe_value(x, depth + 1) for x in list(value)[:50]]

    if isinstance(value, dict):
        return {
            str(k): safe_value(v, depth + 1)
            for k, v in list(value.items())[:50]
        }

    if isinstance(value, (set, frozenset)):
        return [safe_value(x, depth + 1) for x in list(value)[:50]]

    return repr(value)


def format_arg(value):
    val = safe_value(value)
    if isinstance(val, str):
        return val
    try:
        return json.dumps(val, ensure_ascii=False)
    except Exception:
        return str(val)


def is_number_list(value):
    return isinstance(value, list) and all(
        isinstance(x, (int, float)) and not isinstance(x, bool) for x in value
    )


def find_array_candidates(frame):
    candidates = {}
    for source in (frame.f_locals, frame.f_globals):
        for name, value in source.items():
            if name.startswith('__'):
                continue
            if is_number_list(value):
                candidates[name] = value
    return candidates


def pick_array(frame, previous):
    candidates = find_array_candidates(frame)
    if not candidates:
        return previous if previous is not None else []

    if previous is None:
        best_name = sorted(candidates.keys())[0]
        return list(candidates[best_name])

    target_length = len(previous)
    same_length = {n: v for n, v in candidates.items() if len(v) == target_length}
    pool = same_length if same_length else candidates

    def diff_score(value):
        mismatches = sum(1 for a, b in zip(value, previous) if a != b)
        return mismatches + abs(len(value) - len(previous))

    best_name = min(pool, key=lambda n: diff_score(pool[n]))
    return list(pool[best_name])


def snapshot_variables(frame):
    values = {}

    for name, value in frame.f_locals.items():
        if name.startswith('__'):
            continue

        try:
            values[name] = safe_value(copy.deepcopy(value))
        except Exception:
            try:
                values[name] = repr(value)
            except Exception:
                values[name] = '<unavailable>'

    return values


def append_frame(frame, line, action='line', action_label=None, return_val=None):
    global trace_steps, tracked_array

    trace_steps += 1

    if trace_steps > MAX_TRACE_STEPS:
        raise RuntimeError(
            f'Execution exceeded the maximum of {MAX_TRACE_STEPS} traced steps. '
            'This usually means there is an infinite loop.'
        )

    variables = snapshot_variables(frame)
    tracked_array = pick_array(frame, tracked_array)

    frames.append({
        'line': line,
        'variables': variables,
        'array': safe_value(tracked_array),
        'depth': len(call_stack),
        'action': action,
        'actionLabel': action_label,
        'returnValue': return_val,
        'output': list(_cap.lines[-30:]),
    })


def trace(frame, event, arg):
    if frame.f_code.co_filename != FILENAME:
        return None

    key = id(frame)
    func_name = frame.f_code.co_name
    is_user_func = not func_name.startswith('<')

    if event == 'call':
        frame_state[key] = None
        if is_user_func:
            arg_count = frame.f_code.co_argcount
            arg_names = frame.f_code.co_varnames[:arg_count]
            arg_vals = [format_arg(frame.f_locals.get(a)) for a in arg_names]
            label = f"{func_name}({', '.join(arg_vals)})"
            call_stack.append(label)
            append_frame(frame, frame.f_lineno, action='call', action_label=label)
        return trace

    if event == 'line':
        previous_line = frame_state.get(key)

        if previous_line is not None:
            append_frame(frame, previous_line)

        frame_state[key] = frame.f_lineno
        return trace

    if event == 'return':
        previous_line = frame_state.get(key)
        frame_state.pop(key, None)

        if is_user_func:
            popped = call_stack.pop() if call_stack else func_name
            ret_val = None if arg is None else safe_value(arg)
            append_frame(
                frame,
                previous_line if previous_line is not None else frame.f_lineno,
                action='return',
                action_label=popped,
                return_val=ret_val,
            )
        elif previous_line is not None:
            append_frame(frame, previous_line)

        return trace

    return trace


def traceback_line(exc):
    text = ''.join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    matches = re.findall(r'File "' + re.escape(FILENAME) + r'", line (\\d+)', text)
    return int(matches[-1]) if matches else None


namespace = {
    '__name__': '__main__',
}

_orig_stdout = sys.stdout

try:
    compiled = compile(USER_CODE, FILENAME, 'exec')

    sys.stdout = _cap
    sys.settrace(trace)
    try:
        exec(compiled, namespace, namespace)
    finally:
        sys.settrace(None)
        sys.stdout = _orig_stdout

    _cap.flush()
    _runner_output = json.dumps({
        'frames': frames,
        'output': list(_cap.lines),
    }, ensure_ascii=False, allow_nan=False)

except Exception as exc:
    sys.settrace(None)
    sys.stdout = _orig_stdout

    _runner_output = json.dumps({
        'error': str(exc),
        'line': traceback_line(exc),
    }, ensure_ascii=False)

_runner_output
`;

let runChain: Promise<void> = Promise.resolve();

async function handleRun(req: RunRequest): Promise<void> {
  try {
    const pyodide = await pyodideReady;

    try {
      await pyodide.loadPackagesFromImports(req.code);
    } catch {
      // Ignore import scan failures on invalid syntax; compile() reports exact line.
    }

    const globals = pyodide.globals as any;
    globals.set('USER_CODE', req.code);
    globals.set('MAX_TRACE_STEPS', req.maxTraceSteps);

    const rawResult = await pyodide.runPythonAsync(executionScript, {
      filename: 'runner_harness.py',
    });

    const fromGlobal = globals.get('_runner_output');
    const output =
      typeof rawResult === 'string' && rawResult.trim()
        ? rawResult.trim()
        : typeof fromGlobal === 'string'
          ? fromGlobal.trim()
          : '';

    if (!output) {
      throw new Error(
        req.language === 'fa'
          ? 'Python runtime هیچ نتیجه‌ای برنگرداند.'
          : 'The Python runtime returned no execution data.',
      );
    }

    const result = JSON.parse(output) as {
      frames?: TraceFrame[];
      output?: string[];
      error?: string;
      line?: number | null;
    };

    if (result.error) {
      ctx.postMessage({
        type: 'error',
        error: {
          message:
            req.language === 'fa'
              ? `خطا در اجرای Python: ${result.error}`
              : `Python execution error: ${result.error}`,
          line: result.line ?? null,
        },
      });
      return;
    }

    ctx.postMessage({
      type: 'result',
      frames: result.frames ?? [],
      output: result.output ?? [],
    });
  } catch (error) {
    ctx.postMessage({
      type: 'error',
      error: normalizeError(error, req.language),
    });
  }
}

ctx.onmessage = (event: MessageEvent<RunRequest>): void => {
  if (event.data.type !== 'run') {
    return;
  }
  runChain = runChain.then(() => handleRun(event.data));
};