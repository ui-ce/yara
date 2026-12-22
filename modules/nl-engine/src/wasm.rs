use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::{run_with_options, EngineError, RunOptions, RunResult};

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum WasmResponse {
    Ok { result: RunResult },
    Err { error: EngineError },
}

/// اگر `max_steps` یا `max_call_depth` برابر `0` باشد، مقدار پیش‌فرض موتور استفاده می‌شود.
#[wasm_bindgen]
pub fn execute_nl(source: &str, trace: bool, max_steps: usize, max_call_depth: usize) -> String {
    let mut options = RunOptions::default();
    if trace {
        options = options.with_trace();
    }
    if max_steps > 0 {
        options = options.with_max_steps(max_steps);
    }
    if max_call_depth > 0 {
        options = options.with_max_call_depth(max_call_depth);
    }

    let resp = match run_with_options(source, options) {
        Ok(result) => WasmResponse::Ok { result },
        Err(error) => WasmResponse::Err { error },
    };

    serde_json::to_string(&resp).unwrap_or_else(|e| {
        serde_json::json!({
            "status": "err",
            "error": {
                "kind": "runtime",
                "message": format!("JSON serialization failed: {e}"),
                "line": null
            }
        })
        .to_string()
    })
}
