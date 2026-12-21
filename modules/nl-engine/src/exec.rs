use std::collections::{BTreeMap, HashMap};
use std::fmt;

use crate::ast::{Expr, LValue, Stmt, StmtKind};
use crate::evals::{eval_expr_with, Env, EvalContext, EvalError, MapKey, Value};
use crate::trace::{TraceAction, TraceEvent};

pub const DEFAULT_MAX_STEPS: usize = 100_000;
pub const DEFAULT_MAX_CALL_DEPTH: usize = 256;

#[derive(Debug, Clone, PartialEq)]
pub struct FuncDef {
    pub params: Vec<String>,
    pub body: Vec<Stmt>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExecError {
    pub message: String,
    pub line: Option<usize>,
}

impl ExecError {
    pub fn new(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            line: None,
        }
    }

    pub fn at(line: usize, msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
            line: Some(line),
        }
    }
}

impl fmt::Display for ExecError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.line {
            Some(line) => write!(f, "ExecError (line {line}): {}", self.message),
            None => write!(f, "ExecError: {}", self.message),
        }
    }
}

enum ControlFlow {
    None,
    Break(usize),
    Continue(usize),
    Return(Option<Value>),
}

enum ResolvedLValue {
    Var(String),
    Index { name: String, indices: Vec<Value> },
}

fn value_to_list_index(val: &Value, line: usize) -> Result<usize, ExecError> {
    let n = val.as_num().map_err(|e| ExecError::at(line, e.message))?;
    if !n.is_finite() || n.fract() != 0.0 || n < 0.0 {
        return Err(ExecError::at(
            line,
            format!("Expected non-negative integer index, got {n}"),
        ));
    }
    Ok(n as usize)
}

fn format_lvalue(target: &ResolvedLValue) -> String {
    match target {
        ResolvedLValue::Var(name) => name.clone(),
        ResolvedLValue::Index { name, indices } => {
            let mut out = name.clone();
            for idx in indices {
                match idx {
                    Value::Str(s) => out.push_str(&format!("[{s:?}]")),
                    other => out.push_str(&format!("[{}]", format_value(other))),
                }
            }
            out
        }
    }
}

pub struct Executor {
    pub env: Env,
    pub functions: HashMap<String, FuncDef>,
    pub output: Vec<String>,
    pub steps: usize,
    pub max_steps: usize,
    pub call_depth: usize,
    pub max_call_depth: usize,
    pub trace_enabled: bool,
    pub trace: Vec<TraceEvent>,
}

impl Default for Executor {
    fn default() -> Self {
        Self::new()
    }
}

impl Executor {
    pub fn new() -> Self {
        Self {
            env: Env::new(),
            functions: HashMap::new(),
            output: Vec::new(),
            steps: 0,
            max_steps: DEFAULT_MAX_STEPS,
            call_depth: 0,
            max_call_depth: DEFAULT_MAX_CALL_DEPTH,
            trace_enabled: false,
            trace: Vec::new(),
        }
    }

    pub fn with_env(env: Env) -> Self {
        Self {
            env,
            functions: HashMap::new(),
            output: Vec::new(),
            steps: 0,
            max_steps: DEFAULT_MAX_STEPS,
            call_depth: 0,
            max_call_depth: DEFAULT_MAX_CALL_DEPTH,
            trace_enabled: false,
            trace: Vec::new(),
        }
    }

    pub fn with_max_call_depth(mut self, max_call_depth: usize) -> Self {
        self.max_call_depth = max_call_depth;
        self
    }

    pub fn with_max_steps(mut self, max_steps: usize) -> Self {
        self.max_steps = max_steps;
        self
    }

    pub fn with_trace(mut self) -> Self {
        self.trace_enabled = true;
        self
    }

    fn record_trace(&mut self, line: usize, action: TraceAction) {
        if !self.trace_enabled {
            return;
        }
        let env: BTreeMap<String, Value> = self
            .env
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        self.trace.push(TraceEvent {
            step: self.steps,
            line,
            depth: self.call_depth,
            action,
            env,
        });
    }

    pub fn run(&mut self, stmts: &[Stmt]) -> Result<Option<Value>, ExecError> {
        match self.exec_block(stmts)? {
            ControlFlow::None => Ok(None),
            ControlFlow::Return(val) => Ok(val),
            ControlFlow::Break(line) => Err(ExecError::at(line, "'break' used outside of a loop")),
            ControlFlow::Continue(line) => {
                Err(ExecError::at(line, "'continue' used outside of a loop"))
            }
        }
    }

    fn tick(&mut self, line: usize) -> Result<(), ExecError> {
        self.steps += 1;
        if self.steps > self.max_steps {
            return Err(ExecError::at(
                line,
                format!("Execution step limit ({}) exceeded", self.max_steps),
            ));
        }
        Ok(())
    }

    fn eval_in_line(&mut self, expr: &Expr, line: usize) -> Result<Value, ExecError> {
        let mut ctx = ExecEvalCtx {
            exec: self,
            line,
            last_err: None,
        };
        match eval_expr_with(expr, &mut ctx) {
            Ok(val) => Ok(val),
            Err(e) => Err(ctx
                .last_err
                .unwrap_or_else(|| ExecError::at(line, e.message))),
        }
    }

    fn eval_i64(&mut self, expr: &Expr, line: usize) -> Result<i64, ExecError> {
        let n = self
            .eval_in_line(expr, line)?
            .as_num()
            .map_err(|e| ExecError::at(line, e.message))?;
        if !n.is_finite() || n.fract() != 0.0 {
            return Err(ExecError::at(line, format!("Expected integer, got {n}")));
        }
        Ok(n as i64)
    }

    fn eval_usize(&mut self, expr: &Expr, line: usize) -> Result<usize, ExecError> {
        let n = self.eval_i64(expr, line)?;
        if n < 0 {
            return Err(ExecError::at(
                line,
                format!("Expected non-negative integer, got {n}"),
            ));
        }
        Ok(n as usize)
    }

    fn resolve_lvalue(
        &mut self,
        target: &LValue,
        line: usize,
    ) -> Result<ResolvedLValue, ExecError> {
        match target {
            LValue::Var(name) => Ok(ResolvedLValue::Var(name.clone())),
            LValue::Index { name, indices } => {
                let mut resolved = Vec::with_capacity(indices.len());
                for expr in indices {
                    resolved.push(self.eval_in_line(expr, line)?);
                }
                Ok(ResolvedLValue::Index {
                    name: name.clone(),
                    indices: resolved,
                })
            }
        }
    }

    fn read_resolved(&self, target: &ResolvedLValue, line: usize) -> Result<Value, ExecError> {
        match target {
            ResolvedLValue::Var(name) => self
                .env
                .get(name)
                .cloned()
                .ok_or_else(|| ExecError::at(line, format!("Undefined variable: '{name}'"))),
            ResolvedLValue::Index { name, indices } => {
                let mut current = self
                    .env
                    .get(name)
                    .ok_or_else(|| ExecError::at(line, format!("Undefined variable: '{name}'")))?;

                for idx_val in indices {
                    current = match current {
                        Value::List(items) => {
                            let idx = value_to_list_index(idx_val, line)?;
                            items.get(idx).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!(
                                        "Index {idx} out of bounds for list '{name}' of length {}",
                                        items.len()
                                    ),
                                )
                            })?
                        }
                        Value::Map(map) => {
                            let key = MapKey::from_value(idx_val)
                                .map_err(|e| ExecError::at(line, e.message))?;
                            map.get(&key).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!("Key '{key}' not found in map '{name}'"),
                                )
                            })?
                        }
                        other => {
                            return Err(ExecError::at(
                                line,
                                format!("Cannot index into {}", other.type_name()),
                            ));
                        }
                    };
                }
                Ok(current.clone())
            }
        }
    }

    fn write_resolved(
        &mut self,
        target: &ResolvedLValue,
        value: Value,
        line: usize,
    ) -> Result<(), ExecError> {
        match target {
            ResolvedLValue::Var(name) => {
                self.env.insert(name.clone(), value);
                Ok(())
            }
            ResolvedLValue::Index { name, indices } => {
                let mut current = self
                    .env
                    .get_mut(name)
                    .ok_or_else(|| ExecError::at(line, format!("Undefined variable: '{name}'")))?;

                let last = indices.len().saturating_sub(1);
                for (pos, idx_val) in indices.iter().enumerate() {
                    let is_last = pos == last;
                    match current {
                        Value::List(items) => {
                            let idx = value_to_list_index(idx_val, line)?;
                            let len = items.len();
                            let slot = items.get_mut(idx).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!(
                                        "Index {idx} out of bounds for list '{name}' of length {len}"
                                    ),
                                )
                            })?;
                            if is_last {
                                *slot = value;
                                return Ok(());
                            }
                            current = slot;
                        }
                        Value::Map(map) => {
                            let key = MapKey::from_value(idx_val)
                                .map_err(|e| ExecError::at(line, e.message))?;
                            if is_last {
                                map.insert(key, value);
                                return Ok(());
                            }
                            current = map.get_mut(&key).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!("Key '{key}' not found in map '{name}'"),
                                )
                            })?;
                        }
                        other => {
                            return Err(ExecError::at(
                                line,
                                format!("Cannot index-assign into {}", other.type_name()),
                            ));
                        }
                    }
                }
                Ok(())
            }
        }
    }

    fn delete_resolved(&mut self, target: &ResolvedLValue, line: usize) -> Result<(), ExecError> {
        match target {
            ResolvedLValue::Var(name) => {
                if self.env.remove(name).is_none() {
                    return Err(ExecError::at(line, format!("Undefined variable: '{name}'")));
                }
                Ok(())
            }
            ResolvedLValue::Index { name, indices } => {
                let mut current = self
                    .env
                    .get_mut(name)
                    .ok_or_else(|| ExecError::at(line, format!("Undefined variable: '{name}'")))?;

                let last = indices.len().saturating_sub(1);
                for (pos, idx_val) in indices.iter().enumerate() {
                    let is_last = pos == last;
                    match current {
                        Value::List(items) => {
                            let idx = value_to_list_index(idx_val, line)?;
                            let len = items.len();
                            if is_last {
                                if idx >= len {
                                    return Err(ExecError::at(
                                        line,
                                        format!(
                                            "Index {idx} out of bounds for list '{name}' of length {len}"
                                        ),
                                    ));
                                }
                                items.remove(idx);
                                return Ok(());
                            }
                            current = items.get_mut(idx).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!(
                                        "Index {idx} out of bounds for list '{name}' of length {len}"
                                    ),
                                )
                            })?;
                        }
                        Value::Map(map) => {
                            let key = MapKey::from_value(idx_val)
                                .map_err(|e| ExecError::at(line, e.message))?;
                            if is_last {
                                if map.remove(&key).is_none() {
                                    return Err(ExecError::at(
                                        line,
                                        format!("Key '{key}' not found in map '{name}'"),
                                    ));
                                }
                                return Ok(());
                            }
                            current = map.get_mut(&key).ok_or_else(|| {
                                ExecError::at(
                                    line,
                                    format!("Key '{key}' not found in map '{name}'"),
                                )
                            })?;
                        }
                        other => {
                            return Err(ExecError::at(
                                line,
                                format!("Cannot delete from {}", other.type_name()),
                            ));
                        }
                    }
                }
                Ok(())
            }
        }
    }

    fn exec_block(&mut self, stmts: &[Stmt]) -> Result<ControlFlow, ExecError> {
        for stmt in stmts {
            let flow = self.exec_stmt(stmt)?;
            if !matches!(flow, ControlFlow::None) {
                return Ok(flow);
            }
        }
        Ok(ControlFlow::None)
    }

    fn exec_stmt(&mut self, stmt: &Stmt) -> Result<ControlFlow, ExecError> {
        let line = stmt.line;
        self.tick(line)?;

        match &stmt.kind {
            StmtKind::Assign { target, value } => {
                let resolved = self.resolve_lvalue(target, line)?;
                let val = self.eval_in_line(value, line)?;
                let trace_val = self.trace_enabled.then(|| val.clone());
                self.write_resolved(&resolved, val, line)?;
                if let Some(v) = trace_val {
                    self.record_trace(
                        line,
                        TraceAction::Assign {
                            target: format_lvalue(&resolved),
                            value: v,
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::AddAssign { target, delta } => {
                let resolved = self.resolve_lvalue(target, line)?;
                let current = self.read_resolved(&resolved, line)?;
                let rhs = self.eval_in_line(delta, line)?;
                let updated = match (current, rhs) {
                    (Value::Num(a), Value::Num(b)) => Value::Num(a + b),
                    (Value::Str(a), Value::Str(b)) => Value::Str(format!("{a}{b}")),
                    (Value::List(mut a), Value::List(b)) => {
                        a.extend(b);
                        Value::List(a)
                    }
                    (a, b) => {
                        return Err(ExecError::at(
                            line,
                            format!("Cannot add {} and {}", a.type_name(), b.type_name()),
                        ));
                    }
                };
                let trace_val = self.trace_enabled.then(|| updated.clone());
                self.write_resolved(&resolved, updated, line)?;
                if let Some(v) = trace_val {
                    self.record_trace(
                        line,
                        TraceAction::Assign {
                            target: format_lvalue(&resolved),
                            value: v,
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::SubAssign { target, delta } => {
                let resolved = self.resolve_lvalue(target, line)?;
                let current = self
                    .read_resolved(&resolved, line)?
                    .as_num()
                    .map_err(|e| ExecError::at(line, e.message))?;
                let rhs = self
                    .eval_in_line(delta, line)?
                    .as_num()
                    .map_err(|e| ExecError::at(line, e.message))?;
                let next = current - rhs;
                self.write_resolved(&resolved, Value::Num(next), line)?;
                if self.trace_enabled {
                    self.record_trace(
                        line,
                        TraceAction::Assign {
                            target: format_lvalue(&resolved),
                            value: Value::Num(next),
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::Swap { a, b } => {
                let res_a = self.resolve_lvalue(a, line)?;
                let res_b = self.resolve_lvalue(b, line)?;
                let val_a = self.read_resolved(&res_a, line)?;
                let val_b = self.read_resolved(&res_b, line)?;
                self.write_resolved(&res_a, val_b, line)?;
                self.write_resolved(&res_b, val_a, line)?;
                if self.trace_enabled {
                    self.record_trace(
                        line,
                        TraceAction::Swap {
                            a: format_lvalue(&res_a),
                            b: format_lvalue(&res_b),
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::Push { list, value } => {
                let val = self.eval_in_line(value, line)?;
                let trace_val = self.trace_enabled.then(|| val.clone());
                {
                    let slot = self
                        .env
                        .get_mut(list)
                        .ok_or_else(|| ExecError::at(line, format!("Undefined list: '{list}'")))?;
                    match slot {
                        Value::List(items) => items.push(val),
                        other => {
                            return Err(ExecError::at(
                                line,
                                format!("Cannot push into {}", other.type_name()),
                            ));
                        }
                    }
                }
                if let Some(v) = trace_val {
                    self.record_trace(
                        line,
                        TraceAction::Push {
                            list: list.clone(),
                            value: v,
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::Delete { target } => {
                let resolved = self.resolve_lvalue(target, line)?;
                self.delete_resolved(&resolved, line)?;
                if self.trace_enabled {
                    self.record_trace(
                        line,
                        TraceAction::Delete {
                            target: format_lvalue(&resolved),
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::Pop {
                list,
                into,
                from_front,
            } => {
                let popped = {
                    let slot = self
                        .env
                        .get_mut(list)
                        .ok_or_else(|| ExecError::at(line, format!("Undefined list: '{list}'")))?;
                    match slot {
                        Value::List(items) => {
                            if items.is_empty() {
                                return Err(ExecError::at(
                                    line,
                                    format!("Cannot pop from empty list '{list}'"),
                                ));
                            }
                            if *from_front {
                                items.remove(0)
                            } else {
                                items.pop().unwrap()
                            }
                        }
                        other => {
                            return Err(ExecError::at(
                                line,
                                format!("Cannot pop from {}", other.type_name()),
                            ));
                        }
                    }
                };

                let trace_val = self.trace_enabled.then(|| popped.clone());
                let into_label = if let Some(target) = into {
                    let resolved = self.resolve_lvalue(target, line)?;
                    let label = self.trace_enabled.then(|| format_lvalue(&resolved));
                    self.write_resolved(&resolved, popped, line)?;
                    label
                } else {
                    None
                };

                if let Some(v) = trace_val {
                    self.record_trace(
                        line,
                        TraceAction::Pop {
                            list: list.clone(),
                            from_front: *from_front,
                            value: v,
                            into: into_label,
                        },
                    );
                }
                Ok(ControlFlow::None)
            }

            StmtKind::If {
                branches,
                else_body,
            } => {
                for branch in branches {
                    let cond = self
                        .eval_in_line(&branch.cond, branch.line)?
                        .as_bool()
                        .map_err(|e| ExecError::at(branch.line, e.message))?;
                    if cond {
                        return self.exec_block(&branch.body);
                    }
                }
                self.exec_block(else_body)
            }

            StmtKind::While { cond, body } => {
                loop {
                    self.tick(line)?;
                    let ok = self
                        .eval_in_line(cond, line)?
                        .as_bool()
                        .map_err(|e| ExecError::at(line, e.message))?;
                    if !ok {
                        break;
                    }

                    match self.exec_block(body)? {
                        ControlFlow::None | ControlFlow::Continue(_) => {}
                        ControlFlow::Break(_) => break,
                        ControlFlow::Return(val) => return Ok(ControlFlow::Return(val)),
                    }
                }
                Ok(ControlFlow::None)
            }

            StmtKind::ForRange {
                var,
                start,
                end,
                descending,
                body,
            } => {
                let start_val = self.eval_i64(start, line)?;
                let end_val = self.eval_i64(end, line)?;
                let mut i = start_val;

                loop {
                    let keep_going = if *descending {
                        i >= end_val
                    } else {
                        i <= end_val
                    };
                    if !keep_going {
                        break;
                    }

                    self.tick(line)?;
                    let iter_val = Value::Num(i as f64);
                    self.env.insert(var.clone(), iter_val.clone());
                    if self.trace_enabled {
                        self.record_trace(
                            line,
                            TraceAction::LoopIter {
                                var: var.clone(),
                                value: iter_val,
                            },
                        );
                    }

                    match self.exec_block(body)? {
                        ControlFlow::None | ControlFlow::Continue(_) => {}
                        ControlFlow::Break(_) => break,
                        ControlFlow::Return(val) => return Ok(ControlFlow::Return(val)),
                    }

                    if *descending {
                        i -= 1;
                    } else {
                        i += 1;
                    }
                }
                Ok(ControlFlow::None)
            }

            StmtKind::ForEach {
                var,
                iterable,
                body,
            } => {
                let items: Vec<Value> = match self.eval_in_line(iterable, line)? {
                    Value::List(v) => v,
                    Value::Str(s) => s.chars().map(|c| Value::Str(c.to_string())).collect(),
                    Value::Map(m) => m.keys().map(MapKey::to_value).collect(),
                    other => {
                        return Err(ExecError::at(
                            line,
                            format!("Cannot iterate over {}", other.type_name()),
                        ));
                    }
                };

                for item in items {
                    self.tick(line)?;
                    let trace_item = self.trace_enabled.then(|| item.clone());
                    self.env.insert(var.clone(), item);
                    if let Some(v) = trace_item {
                        self.record_trace(
                            line,
                            TraceAction::LoopIter {
                                var: var.clone(),
                                value: v,
                            },
                        );
                    }

                    match self.exec_block(body)? {
                        ControlFlow::None | ControlFlow::Continue(_) => {}
                        ControlFlow::Break(_) => break,
                        ControlFlow::Return(val) => return Ok(ControlFlow::Return(val)),
                    }
                }
                Ok(ControlFlow::None)
            }

            StmtKind::Repeat { count, body } => {
                let times = self.eval_usize(count, line)?;
                for _ in 0..times {
                    self.tick(line)?;
                    match self.exec_block(body)? {
                        ControlFlow::None | ControlFlow::Continue(_) => {}
                        ControlFlow::Break(_) => break,
                        ControlFlow::Return(val) => return Ok(ControlFlow::Return(val)),
                    }
                }
                Ok(ControlFlow::None)
            }

            StmtKind::FuncDef { name, params, body } => {
                self.functions.insert(
                    name.clone(),
                    FuncDef {
                        params: params.clone(),
                        body: body.clone(),
                    },
                );
                Ok(ControlFlow::None)
            }

            StmtKind::Call { name, args } => {
                let mut values = Vec::with_capacity(args.len());
                for arg in args {
                    values.push(self.eval_in_line(arg, line)?);
                }
                self.call_function(name, values, line)?;
                Ok(ControlFlow::None)
            }

            StmtKind::Break => Ok(ControlFlow::Break(line)),
            StmtKind::Continue => Ok(ControlFlow::Continue(line)),

            StmtKind::Return(expr) => {
                let val = match expr {
                    Some(e) => Some(self.eval_in_line(e, line)?),
                    None => None,
                };
                if self.trace_enabled && self.call_depth == 0 {
                    self.record_trace(
                        line,
                        TraceAction::Return {
                            name: None,
                            value: val.clone(),
                        },
                    );
                }
                Ok(ControlFlow::Return(val))
            }

            StmtKind::Print(expr) => {
                let val = self.eval_in_line(expr, line)?;
                let text = format_value(&val);
                if self.trace_enabled {
                    self.record_trace(line, TraceAction::Print { text: text.clone() });
                }
                self.output.push(text);
                Ok(ControlFlow::None)
            }

            StmtKind::Pass => Ok(ControlFlow::None),
        }
    }

    fn call_function(
        &mut self,
        name: &str,
        args: Vec<Value>,
        call_line: usize,
    ) -> Result<Option<Value>, ExecError> {
        let func = self
            .functions
            .get(name)
            .cloned()
            .ok_or_else(|| ExecError::at(call_line, format!("Undefined function: '{name}'")))?;

        if args.len() != func.params.len() {
            return Err(ExecError::at(
                call_line,
                format!(
                    "Function '{name}' expects {} argument(s), got {}",
                    func.params.len(),
                    args.len()
                ),
            ));
        }

        if self.call_depth >= self.max_call_depth {
            return Err(ExecError::at(
                call_line,
                format!("Maximum recursion depth ({}) exceeded", self.max_call_depth),
            ));
        }

        let trace_args = self.trace_enabled.then(|| args.clone());

        let mut local_env = Env::new();
        for (param, val) in func.params.into_iter().zip(args) {
            local_env.insert(param, val);
        }

        let saved_env = std::mem::replace(&mut self.env, local_env);
        self.call_depth += 1;

        if let Some(call_args) = trace_args {
            self.record_trace(
                call_line,
                TraceAction::Call {
                    name: name.to_string(),
                    args: call_args,
                },
            );
        }

        let exec_res = self.exec_block(&func.body);

        if self.trace_enabled {
            match &exec_res {
                Ok(ControlFlow::Return(val)) => {
                    self.record_trace(
                        call_line,
                        TraceAction::Return {
                            name: Some(name.to_string()),
                            value: val.clone(),
                        },
                    );
                }
                Ok(ControlFlow::None) => {
                    self.record_trace(
                        call_line,
                        TraceAction::Return {
                            name: Some(name.to_string()),
                            value: None,
                        },
                    );
                }
                _ => {}
            }
        }

        self.call_depth -= 1;
        self.env = saved_env;

        match exec_res? {
            ControlFlow::None => Ok(None),
            ControlFlow::Return(val) => Ok(val),
            ControlFlow::Break(line) => Err(ExecError::at(line, "'break' used outside of a loop")),
            ControlFlow::Continue(line) => {
                Err(ExecError::at(line, "'continue' used outside of a loop"))
            }
        }
    }
}

struct ExecEvalCtx<'a> {
    exec: &'a mut Executor,
    line: usize,
    last_err: Option<ExecError>,
}

impl EvalContext for ExecEvalCtx<'_> {
    fn get_var(&self, name: &str) -> Option<Value> {
        self.exec.env.get(name).cloned()
    }

    fn call_func(&mut self, name: &str, args: Vec<Value>) -> Result<Value, EvalError> {
        match self.exec.call_function(name, args, self.line) {
            Ok(Some(val)) => Ok(val),
            Ok(None) => {
                let err = ExecError::at(
                    self.line,
                    format!("Function '{name}' did not return a value"),
                );
                let msg = err.message.clone();
                self.last_err = Some(err);
                Err(EvalError::new(msg))
            }
            Err(err) => {
                let msg = err.message.clone();
                self.last_err = Some(err);
                Err(EvalError::new(msg))
            }
        }
    }
}

pub fn format_value(val: &Value) -> String {
    match val {
        Value::Num(n) => {
            if n.is_finite() && n.fract() == 0.0 {
                format!("{}", *n as i64)
            } else {
                format!("{n}")
            }
        }
        Value::Bool(b) => b.to_string(),
        Value::Str(s) => s.clone(),
        Value::List(items) => {
            let inner = items
                .iter()
                .map(format_value)
                .collect::<Vec<_>>()
                .join(", ");
            format!("[{inner}]")
        }
        Value::Map(map) => {
            let inner = map
                .iter()
                .map(|(k, v)| format!("{k}: {}", format_value(v)))
                .collect::<Vec<_>>()
                .join(", ");
            format!("{{{inner}}}")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ast::{BinOp, IfBranch};

    fn stmt(line: usize, kind: StmtKind) -> Stmt {
        Stmt { line, kind }
    }

    #[test]
    fn test_mutations_swap_and_list_ops() {
        let program = vec![
            stmt(
                1,
                StmtKind::Assign {
                    target: LValue::Var("arr".into()),
                    value: Expr::List(vec![Expr::Number(10.0), Expr::Number(20.0)]),
                },
            ),
            stmt(
                2,
                StmtKind::Push {
                    list: "arr".into(),
                    value: Expr::Number(30.0),
                },
            ),
            // swap(arr[0], arr[2]) -> [30, 20, 10]
            stmt(
                3,
                StmtKind::Swap {
                    a: LValue::Index {
                        name: "arr".into(),
                        indices: vec![Expr::Number(0.0)],
                    },
                    b: LValue::Index {
                        name: "arr".into(),
                        indices: vec![Expr::Number(2.0)],
                    },
                },
            ),
            // arr[1] += 5 -> [30, 25, 10]
            stmt(
                4,
                StmtKind::AddAssign {
                    target: LValue::Index {
                        name: "arr".into(),
                        indices: vec![Expr::Number(1.0)],
                    },
                    delta: Expr::Number(5.0),
                },
            ),
            // pop front -> first = 30, arr = [25, 10]
            stmt(
                5,
                StmtKind::Pop {
                    list: "arr".into(),
                    into: Some(LValue::Var("first".into())),
                    from_front: true,
                },
            ),
            // pop back -> last = 10, arr = [25]
            stmt(
                6,
                StmtKind::Pop {
                    list: "arr".into(),
                    into: Some(LValue::Var("last".into())),
                    from_front: false,
                },
            ),
            stmt(
                7,
                StmtKind::SubAssign {
                    target: LValue::Var("first".into()),
                    delta: Expr::Var("last".into()),
                },
            ),
        ];

        let mut exec = Executor::new();
        assert_eq!(exec.run(&program), Ok(None));
        assert_eq!(exec.env.get("first"), Some(&Value::Num(20.0)));
        assert_eq!(exec.env.get("last"), Some(&Value::Num(10.0)));
        assert_eq!(
            exec.env.get("arr"),
            Some(&Value::List(vec![Value::Num(25.0)]))
        );
    }

    #[test]
    fn test_loops_branches_and_print() {
        let program = vec![
            stmt(
                1,
                StmtKind::Assign {
                    target: LValue::Var("sum".into()),
                    value: Expr::Number(0.0),
                },
            ),
            stmt(
                2,
                StmtKind::ForRange {
                    var: "i".into(),
                    start: Expr::Number(1.0),
                    end: Expr::Number(5.0),
                    descending: false,
                    body: vec![stmt(
                        3,
                        StmtKind::AddAssign {
                            target: LValue::Var("sum".into()),
                            delta: Expr::Var("i".into()),
                        },
                    )],
                },
            ),
            stmt(
                4,
                StmtKind::Assign {
                    target: LValue::Var("down".into()),
                    value: Expr::List(vec![]),
                },
            ),
            stmt(
                5,
                StmtKind::ForRange {
                    var: "k".into(),
                    start: Expr::Number(3.0),
                    end: Expr::Number(1.0),
                    descending: true,
                    body: vec![stmt(
                        6,
                        StmtKind::Push {
                            list: "down".into(),
                            value: Expr::Var("k".into()),
                        },
                    )],
                },
            ),
            stmt(
                7,
                StmtKind::Repeat {
                    count: Expr::Number(4.0),
                    body: vec![stmt(
                        8,
                        StmtKind::AddAssign {
                            target: LValue::Var("sum".into()),
                            delta: Expr::Number(1.0),
                        },
                    )],
                },
            ),
            stmt(9, StmtKind::Print(Expr::Var("sum".into()))),
            stmt(10, StmtKind::Print(Expr::Var("down".into()))),
        ];

        let mut exec = Executor::new();
        assert_eq!(exec.run(&program), Ok(None));
        assert_eq!(exec.output, vec!["19", "[3, 2, 1]"]);
    }

    #[test]
    fn test_break_continue_and_return() {
        let program = vec![
            stmt(
                1,
                StmtKind::Assign {
                    target: LValue::Var("acc".into()),
                    value: Expr::Number(0.0),
                },
            ),
            stmt(
                2,
                StmtKind::ForEach {
                    var: "x".into(),
                    iterable: Expr::List(vec![
                        Expr::Number(1.0),
                        Expr::Number(2.0),
                        Expr::Number(3.0),
                        Expr::Number(4.0),
                        Expr::Number(5.0),
                    ]),
                    body: vec![
                        stmt(
                            3,
                            StmtKind::If {
                                branches: vec![
                                    IfBranch {
                                        line: 3,
                                        cond: Expr::Binary {
                                            op: BinOp::Eq,
                                            left: Box::new(Expr::Var("x".into())),
                                            right: Box::new(Expr::Number(5.0)),
                                        },
                                        body: vec![stmt(4, StmtKind::Break)],
                                    },
                                    IfBranch {
                                        line: 5,
                                        cond: Expr::Binary {
                                            op: BinOp::Eq,
                                            left: Box::new(Expr::Binary {
                                                op: BinOp::Mod,
                                                left: Box::new(Expr::Var("x".into())),
                                                right: Box::new(Expr::Number(2.0)),
                                            }),
                                            right: Box::new(Expr::Number(0.0)),
                                        },
                                        body: vec![stmt(6, StmtKind::Continue)],
                                    },
                                ],
                                else_body: vec![],
                            },
                        ),
                        stmt(
                            7,
                            StmtKind::AddAssign {
                                target: LValue::Var("acc".into()),
                                delta: Expr::Var("x".into()),
                            },
                        ),
                    ],
                },
            ),
            stmt(8, StmtKind::Return(Some(Expr::Var("acc".into())))),
            stmt(9, StmtKind::Print(Expr::Str("unreachable".into()))),
        ];

        let mut exec = Executor::new();
        assert_eq!(exec.run(&program), Ok(Some(Value::Num(4.0))));
        assert!(exec.output.is_empty());
    }

    #[test]
    fn test_runtime_guards() {
        let infinite = vec![stmt(
            1,
            StmtKind::While {
                cond: Expr::Bool(true),
                body: vec![stmt(2, StmtKind::Pass)],
            },
        )];
        let mut exec = Executor::new().with_max_steps(50);
        let err = exec.run(&infinite).unwrap_err();
        assert!(err.message.contains("step limit"));

        let bad_break = vec![stmt(4, StmtKind::Break)];
        let mut exec2 = Executor::new();
        let err2 = exec2.run(&bad_break).unwrap_err();
        assert_eq!(err2.line, Some(4));

        let empty_pop = vec![
            stmt(
                1,
                StmtKind::Assign {
                    target: LValue::Var("a".into()),
                    value: Expr::List(vec![]),
                },
            ),
            stmt(
                2,
                StmtKind::Pop {
                    list: "a".into(),
                    into: None,
                    from_front: false,
                },
            ),
        ];
        let mut exec3 = Executor::new();
        assert_eq!(exec3.run(&empty_pop).unwrap_err().line, Some(2));
    }
}
