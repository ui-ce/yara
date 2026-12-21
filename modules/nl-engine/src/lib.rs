pub mod ast;
pub mod evals;
pub mod exec;
pub mod parser;
pub mod stmt_parser;
pub mod trace;

#[cfg(feature = "wasm")]
pub mod wasm;

use std::collections::BTreeMap;
use std::fmt;

use serde::Serialize;

use crate::evals::Value;
use crate::exec::{ExecError, Executor, DEFAULT_MAX_CALL_DEPTH, DEFAULT_MAX_STEPS};
use crate::parser::ParserError;
use crate::stmt_parser::parse_program;
use crate::trace::TraceEvent;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EngineErrorKind {
    Parse,
    Runtime,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EngineError {
    pub kind: EngineErrorKind,
    pub message: String,
    pub line: Option<usize>,
}

impl fmt::Display for EngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let prefix = match self.kind {
            EngineErrorKind::Parse => "ParseError",
            EngineErrorKind::Runtime => "RuntimeError",
        };
        match self.line {
            Some(line) => write!(f, "{prefix} (line {line}): {}", self.message),
            None => write!(f, "{prefix}: {}", self.message),
        }
    }
}

impl std::error::Error for EngineError {}

impl From<ParserError> for EngineError {
    fn from(err: ParserError) -> Self {
        Self {
            kind: EngineErrorKind::Parse,
            message: err.message,
            line: err.line,
        }
    }
}

impl From<ExecError> for EngineError {
    fn from(err: ExecError) -> Self {
        Self {
            kind: EngineErrorKind::Runtime,
            message: err.message,
            line: err.line,
        }
    }
}

#[derive(Debug, Clone)]
pub struct RunOptions {
    pub max_steps: usize,
    pub max_call_depth: usize,
    pub trace: bool,
}

impl Default for RunOptions {
    fn default() -> Self {
        Self {
            max_steps: DEFAULT_MAX_STEPS,
            max_call_depth: DEFAULT_MAX_CALL_DEPTH,
            trace: false,
        }
    }
}

impl RunOptions {
    pub fn with_trace(mut self) -> Self {
        self.trace = true;
        self
    }

    pub fn with_max_steps(mut self, max_steps: usize) -> Self {
        self.max_steps = max_steps;
        self
    }

    pub fn with_max_call_depth(mut self, max_call_depth: usize) -> Self {
        self.max_call_depth = max_call_depth;
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RunResult {
    pub output: Vec<String>,
    pub return_value: Option<Value>,
    pub env: BTreeMap<String, Value>,
    pub steps: usize,
    pub trace: Vec<TraceEvent>,
}

impl RunResult {
    pub fn to_json(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string(self)
    }

    pub fn to_json_pretty(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string_pretty(self)
    }
}

pub fn run(source: &str) -> Result<RunResult, EngineError> {
    run_with_options(source, RunOptions::default())
}

pub fn run_with_trace(source: &str) -> Result<RunResult, EngineError> {
    run_with_options(source, RunOptions::default().with_trace())
}

pub fn run_with_options(source: &str, options: RunOptions) -> Result<RunResult, EngineError> {
    let stmts = parse_program(source)?;

    let mut exec = Executor::new()
        .with_max_steps(options.max_steps)
        .with_max_call_depth(options.max_call_depth);

    if options.trace {
        exec = exec.with_trace();
    }

    let return_value = exec.run(&stmts)?;
    let env: BTreeMap<String, Value> = exec.env.into_iter().collect();

    Ok(RunResult {
        output: exec.output,
        return_value,
        env,
        steps: exec.steps,
        trace: exec.trace,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::trace::TraceAction;

    #[test]
    fn test_run_api_and_json_output() {
        let code = [
            "arr = [2, 1]",
            "swap arr[0], arr[1]",
            "graph = {0: arr}",
            "print graph[0]",
            "return len(graph[0])",
        ]
        .join("\n");

        let plain = run(&code).unwrap();
        assert_eq!(plain.output, vec!["[1, 2]"]);
        assert_eq!(plain.return_value, Some(Value::Num(2.0)));
        assert!(plain.trace.is_empty());
        assert!(plain.steps > 0);

        let traced = run_with_trace(&code).unwrap();
        assert!(traced.trace.iter().any(|e| {
            matches!(&e.action, TraceAction::Swap { a, b } if a == "arr[0]" && b == "arr[1]")
        }));

        let raw_json = traced.to_json_pretty().unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&raw_json).unwrap();

        assert_eq!(parsed["output"], serde_json::json!(["[1, 2]"]));
        assert_eq!(parsed["return_value"], serde_json::json!(2));
        assert_eq!(parsed["env"]["graph"]["0"], serde_json::json!([1, 2]));

        let events = parsed["trace"].as_array().unwrap();
        assert!(events.iter().any(|ev| ev["action"]["type"] == "swap"));
    }

    #[test]
    fn test_engine_error_parse_and_runtime_json() {
        let parse_err = run("if true:\nprint 1").unwrap_err();
        assert_eq!(parse_err.kind, EngineErrorKind::Parse);
        assert_eq!(parse_err.line, Some(1));
        let p_json: serde_json::Value = serde_json::to_value(&parse_err).unwrap();
        assert_eq!(p_json["kind"], "parse");
        assert_eq!(p_json["line"], 1);

        let rt_err = run("x = 1 / 0").unwrap_err();
        assert_eq!(rt_err.kind, EngineErrorKind::Runtime);
        assert_eq!(rt_err.line, Some(1));
        let r_json: serde_json::Value = serde_json::to_value(&rt_err).unwrap();
        assert_eq!(r_json["kind"], "runtime");
        assert_eq!(r_json["line"], 1);
    }
}
