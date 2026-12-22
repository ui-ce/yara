import { Injectable, signal } from '@angular/core';
import init, { execute_nl } from '../wasm/nl_engine';
import {
  EngineError,
  RunNlOptions,
  RunResult,
  WasmResponse,
} from '../models/nl-engine.model';

@Injectable({ providedIn: 'root' })
export class WasmNlEngineService {
  private initPromise: Promise<void> | null = null;

  readonly lastResult = signal<RunResult | null>(null);
  readonly error = signal<EngineError | null>(null);

  private ensureReady(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = init({ module_or_path: '/wasm/nl_engine_bg.wasm' })
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    return this.initPromise;
  }

  async run(source: string, options: RunNlOptions = {}): Promise<WasmResponse> {
    try {
      await this.ensureReady();
      const raw = execute_nl(
        source,
        options.trace ?? false,
        options.maxSteps ?? 0,
        options.maxCallDepth ?? 0,
      );
      const response = JSON.parse(raw) as WasmResponse;

      if (response.status === 'ok') {
        this.lastResult.set(response.result);
        this.error.set(null);
      } else {
        this.lastResult.set(null);
        this.error.set(response.error);
      }

      return response;
    } catch (err) {
      const error: EngineError = {
        kind: 'runtime',
        message: err instanceof Error ? err.message : String(err),
        line: null,
      };
      this.lastResult.set(null);
      this.error.set(error);
      return { status: 'err', error };
    }
  }
}
