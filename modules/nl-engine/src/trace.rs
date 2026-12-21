use serde::Serialize;
use std::collections::BTreeMap;
use std::fmt;

use crate::evals::Value;
use crate::exec::format_value;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TraceAction {
    Assign {
        target: String,
        value: Value,
    },
    Swap {
        a: String,
        b: String,
    },
    Push {
        list: String,
        value: Value,
    },
    Pop {
        list: String,
        from_front: bool,
        value: Value,
        into: Option<String>,
    },
    Delete {
        target: String,
    },
    LoopIter {
        var: String,
        value: Value,
    },
    Print {
        text: String,
    },
    Call {
        name: String,
        args: Vec<Value>,
    },
    Return {
        name: Option<String>,
        value: Option<Value>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TraceEvent {
    pub step: usize,
    pub line: usize,
    pub depth: usize,
    pub action: TraceAction,
    pub env: BTreeMap<String, Value>,
}

impl fmt::Display for TraceAction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TraceAction::Assign { target, value } => {
                write!(f, "{target} = {}", format_value(value))
            }
            TraceAction::Swap { a, b } => write!(f, "swap {a}, {b}"),
            TraceAction::Push { list, value } => {
                write!(f, "push {} to {list}", format_value(value))
            }
            TraceAction::Pop {
                list,
                from_front,
                value,
                into,
            } => {
                let op = if *from_front { "pop_front" } else { "pop" };
                match into {
                    Some(dst) => write!(f, "{dst} = {op} {list} -> {}", format_value(value)),
                    None => write!(f, "{op} {list} -> {}", format_value(value)),
                }
            }
            TraceAction::Delete { target } => write!(f, "del {target}"),
            TraceAction::LoopIter { var, value } => {
                write!(f, "loop {var} = {}", format_value(value))
            }
            TraceAction::Print { text } => write!(f, "print {text:?}"),
            TraceAction::Call { name, args } => {
                let rendered = args.iter().map(format_value).collect::<Vec<_>>().join(", ");
                write!(f, "call {name}({rendered})")
            }
            TraceAction::Return { name, value } => {
                let who = name.as_deref().unwrap_or("<main>");
                match value {
                    Some(v) => write!(f, "return from {who} -> {}", format_value(v)),
                    None => write!(f, "return from {who}"),
                }
            }
        }
    }
}

impl fmt::Display for TraceEvent {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let indent = "  ".repeat(self.depth);
        let env_str = self
            .env
            .iter()
            .map(|(k, v)| format!("{k}={}", format_value(v)))
            .collect::<Vec<_>>()
            .join(", ");
        write!(
            f,
            "[#{:03} L{:02}] {indent}{}  |  {{{env_str}}}",
            self.step, self.line, self.action
        )
    }
}

pub fn format_trace(events: &[TraceEvent]) -> String {
    events
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join("\n")
}
pub fn trace_to_json(events: &[TraceEvent]) -> Result<String, serde_json::Error> {
    serde_json::to_string_pretty(events)
}
