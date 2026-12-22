use serde::{Serialize, Serializer};
use std::collections::{BTreeMap, HashMap};
use std::fmt;

use crate::ast::{BinOp, Expr, UnaryOp};

pub type Env = HashMap<String, Value>;

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Num(f64),
    Bool(bool),
    Str(String),
    List(Vec<Value>),
    Map(BTreeMap<MapKey, Value>),
}

#[derive(Debug, Clone, PartialEq)]
pub struct EvalError {
    pub message: String,
}

impl EvalError {
    pub fn new(msg: impl Into<String>) -> Self {
        Self {
            message: msg.into(),
        }
    }
}

impl fmt::Display for EvalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "EvalError: {}", self.message)
    }
}

impl Value {
    pub fn type_name(&self) -> &'static str {
        match self {
            Value::Num(_) => "number",
            Value::Bool(_) => "bool",
            Value::Str(_) => "string",
            Value::List(_) => "list",
            Value::Map(_) => "map",
        }
    }

    pub fn as_num(&self) -> Result<f64, EvalError> {
        match self {
            Value::Num(n) => Ok(*n),
            _ => Err(EvalError::new(format!(
                "Expected number, got {}",
                self.type_name()
            ))),
        }
    }

    pub fn as_bool(&self) -> Result<bool, EvalError> {
        match self {
            Value::Bool(b) => Ok(*b),
            _ => Err(EvalError::new(format!(
                "Expected bool, got {}",
                self.type_name()
            ))),
        }
    }
}

const MAX_SAFE_JSON_INT: f64 = 9_007_199_254_740_991.0;

impl Serialize for MapKey {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            MapKey::Int(n) => serializer.serialize_str(&n.to_string()),
            MapKey::Str(s) => serializer.serialize_str(s),
        }
    }
}

impl Serialize for Value {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Value::Num(n)
                if n.is_finite()
                    && n.fract() == 0.0
                    && *n >= -MAX_SAFE_JSON_INT
                    && *n <= MAX_SAFE_JSON_INT =>
            {
                serializer.serialize_i64(*n as i64)
            }
            Value::Num(n) => serializer.serialize_f64(*n),
            Value::Bool(b) => serializer.serialize_bool(*b),
            Value::Str(s) => serializer.serialize_str(s),
            Value::List(items) => items.serialize(serializer),
            Value::Map(map) => map.serialize(serializer),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum MapKey {
    Int(i64),
    Str(String),
}

impl MapKey {
    pub fn from_value(val: &Value) -> Result<Self, EvalError> {
        match val {
            Value::Str(s) => Ok(MapKey::Str(s.clone())),
            Value::Num(n) if n.is_finite() && n.fract() == 0.0 => Ok(MapKey::Int(*n as i64)),
            Value::Num(n) => Err(EvalError::new(format!(
                "Map key must be a string or integer, got {n}"
            ))),
            other => Err(EvalError::new(format!(
                "Map key must be a string or integer, got {}",
                other.type_name()
            ))),
        }
    }

    pub fn to_value(&self) -> Value {
        match self {
            MapKey::Int(n) => Value::Num(*n as f64),
            MapKey::Str(s) => Value::Str(s.clone()),
        }
    }
}

impl fmt::Display for MapKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MapKey::Int(n) => write!(f, "{n}"),
            MapKey::Str(s) => write!(f, "{s}"),
        }
    }
}

pub trait EvalContext {
    fn get_var(&self, name: &str) -> Option<Value>;
    fn call_func(&mut self, name: &str, args: Vec<Value>) -> Result<Value, EvalError>;
}

struct EnvRef<'a>(&'a Env);

impl EvalContext for EnvRef<'_> {
    fn get_var(&self, name: &str) -> Option<Value> {
        self.0.get(name).cloned()
    }

    fn call_func(&mut self, name: &str, _args: Vec<Value>) -> Result<Value, EvalError> {
        Err(EvalError::new(format!("Unknown function: '{name}'")))
    }
}

pub fn eval_expr(expr: &Expr, env: &Env) -> Result<Value, EvalError> {
    eval_expr_with(expr, &mut EnvRef(env))
}

pub fn eval_expr_with<C: EvalContext>(expr: &Expr, ctx: &mut C) -> Result<Value, EvalError> {
    match expr {
        Expr::Number(n) => Ok(Value::Num(*n)),
        Expr::Bool(b) => Ok(Value::Bool(*b)),
        Expr::Str(s) => Ok(Value::Str(s.clone())),

        Expr::List(items) => {
            let mut values = Vec::with_capacity(items.len());
            for item in items {
                values.push(eval_expr_with(item, ctx)?);
            }
            Ok(Value::List(values))
        }

        Expr::Var(name) => ctx
            .get_var(name)
            .ok_or_else(|| EvalError::new(format!("Undefined variable: '{name}'"))),

        Expr::Index { target, index } => {
            let target_val = eval_expr_with(target, ctx)?;
            let index_val = eval_expr_with(index, ctx)?;
            eval_index(target_val, index_val)
        }

        Expr::Len(inner) => match eval_expr_with(inner, ctx)? {
            Value::List(items) => Ok(Value::Num(items.len() as f64)),
            Value::Str(s) => Ok(Value::Num(s.chars().count() as f64)),
            Value::Map(map) => Ok(Value::Num(map.len() as f64)),
            other => Err(EvalError::new(format!(
                "len() expects list, string, or map, got {}",
                other.type_name()
            ))),
        },

        Expr::Abs(inner) => {
            let n = eval_expr_with(inner, ctx)?.as_num()?;
            Ok(Value::Num(n.abs()))
        }

        Expr::Min(args) => eval_min_max(args, ctx, true),
        Expr::Max(args) => eval_min_max(args, ctx, false),

        Expr::Call { name, args } => {
            let mut values = Vec::with_capacity(args.len());
            for arg in args {
                values.push(eval_expr_with(arg, ctx)?);
            }
            ctx.call_func(name, values)
        }
        Expr::Map(entries) => {
            let mut map = BTreeMap::new();
            for (k_expr, v_expr) in entries {
                let k_val = eval_expr_with(k_expr, ctx)?;
                let key = MapKey::from_value(&k_val)?;
                let val = eval_expr_with(v_expr, ctx)?;
                map.insert(key, val);
            }
            Ok(Value::Map(map))
        }

        Expr::Unary { op, expr } => {
            let val = eval_expr_with(expr, ctx)?;
            match op {
                UnaryOp::Neg => Ok(Value::Num(-val.as_num()?)),
                UnaryOp::Not => Ok(Value::Bool(!val.as_bool()?)),
            }
        }

        Expr::Binary { op, left, right } => eval_binary(*op, left, right, ctx),
    }
}

fn value_to_usize(val: &Value) -> Result<usize, EvalError> {
    let raw = val.as_num()?;
    if !raw.is_finite() || raw.fract() != 0.0 || raw < 0.0 {
        return Err(EvalError::new(format!(
            "Index must be a non-negative integer, got {raw}"
        )));
    }
    Ok(raw as usize)
}

fn eval_index(target: Value, index: Value) -> Result<Value, EvalError> {
    match target {
        Value::Map(map) => {
            let key = MapKey::from_value(&index)?;
            map.get(&key)
                .cloned()
                .ok_or_else(|| EvalError::new(format!("Key '{key}' not found in map")))
        }
        Value::List(items) => {
            let idx = value_to_usize(&index)?;
            items.get(idx).cloned().ok_or_else(|| {
                EvalError::new(format!(
                    "Index {idx} out of bounds for list of length {}",
                    items.len()
                ))
            })
        }
        Value::Str(s) => {
            let idx = value_to_usize(&index)?;
            s.chars()
                .nth(idx)
                .map(|ch| Value::Str(ch.to_string()))
                .ok_or_else(|| {
                    EvalError::new(format!(
                        "Index {idx} out of bounds for string of length {}",
                        s.chars().count()
                    ))
                })
        }
        other => Err(EvalError::new(format!(
            "Cannot index into {}",
            other.type_name()
        ))),
    }
}

fn eval_min_max<C: EvalContext>(
    args: &[Expr],
    ctx: &mut C,
    is_min: bool,
) -> Result<Value, EvalError> {
    let fn_name = if is_min { "min" } else { "max" };
    if args.is_empty() {
        return Err(EvalError::new(format!(
            "{fn_name}() expects at least 1 argument"
        )));
    }

    let nums: Vec<f64> = if args.len() == 1 {
        match eval_expr_with(&args[0], ctx)? {
            Value::List(items) => {
                if items.is_empty() {
                    return Err(EvalError::new(format!(
                        "{fn_name}() received an empty list"
                    )));
                }
                items
                    .iter()
                    .map(Value::as_num)
                    .collect::<Result<Vec<_>, _>>()?
            }
            Value::Num(n) => vec![n],
            other => {
                return Err(EvalError::new(format!(
                    "{fn_name}() expects numbers or a list of numbers, got {}",
                    other.type_name()
                )));
            }
        }
    } else {
        args.iter()
            .map(|arg| eval_expr_with(arg, ctx)?.as_num())
            .collect::<Result<Vec<_>, _>>()?
    };

    let mut best = nums[0];
    for &n in &nums[1..] {
        if (is_min && n < best) || (!is_min && n > best) {
            best = n;
        }
    }
    Ok(Value::Num(best))
}

fn eval_binary<C: EvalContext>(
    op: BinOp,
    left: &Expr,
    right: &Expr,
    ctx: &mut C,
) -> Result<Value, EvalError> {
    match op {
        BinOp::And => {
            if !eval_expr_with(left, ctx)?.as_bool()? {
                return Ok(Value::Bool(false));
            }
            return Ok(Value::Bool(eval_expr_with(right, ctx)?.as_bool()?));
        }
        BinOp::Or => {
            if eval_expr_with(left, ctx)?.as_bool()? {
                return Ok(Value::Bool(true));
            }
            return Ok(Value::Bool(eval_expr_with(right, ctx)?.as_bool()?));
        }
        _ => {}
    }

    let lhs = eval_expr_with(left, ctx)?;
    let rhs = eval_expr_with(right, ctx)?;

    match op {
        BinOp::Add => match (lhs, rhs) {
            (Value::Num(a), Value::Num(b)) => Ok(Value::Num(a + b)),
            (Value::Str(a), Value::Str(b)) => Ok(Value::Str(format!("{a}{b}"))),
            (Value::List(mut a), Value::List(b)) => {
                a.extend(b);
                Ok(Value::List(a))
            }
            (a, b) => Err(EvalError::new(format!(
                "Cannot add {} and {}",
                a.type_name(),
                b.type_name()
            ))),
        },

        BinOp::Sub => Ok(Value::Num(lhs.as_num()? - rhs.as_num()?)),
        BinOp::Mul => Ok(Value::Num(lhs.as_num()? * rhs.as_num()?)),

        BinOp::Div => {
            let (a, b) = (lhs.as_num()?, rhs.as_num()?);
            if b == 0.0 {
                return Err(EvalError::new("Division by zero"));
            }
            Ok(Value::Num(a / b))
        }

        BinOp::FloorDiv => {
            let (a, b) = (lhs.as_num()?, rhs.as_num()?);
            if b == 0.0 {
                return Err(EvalError::new("Floor division by zero"));
            }
            Ok(Value::Num((a / b).floor()))
        }

        BinOp::Mod => {
            let (a, b) = (lhs.as_num()?, rhs.as_num()?);
            if b == 0.0 {
                return Err(EvalError::new("Modulo by zero"));
            }
            Ok(Value::Num(a % b))
        }

        BinOp::Eq => Ok(Value::Bool(lhs == rhs)),
        BinOp::Ne => Ok(Value::Bool(lhs != rhs)),

        BinOp::In | BinOp::NotIn => {
            let found = match &rhs {
                Value::List(items) => items.contains(&lhs),
                Value::Map(map) => match MapKey::from_value(&lhs) {
                    Ok(key) => map.contains_key(&key),
                    Err(_) => false,
                },
                Value::Str(haystack) => match &lhs {
                    Value::Str(needle) => haystack.contains(needle.as_str()),
                    other => {
                        return Err(EvalError::new(format!(
                            "'in <string>' requires string as left operand, got {}",
                            other.type_name()
                        )));
                    }
                },
                other => {
                    return Err(EvalError::new(format!(
                        "Cannot use 'in' with {}",
                        other.type_name()
                    )));
                }
            };
            Ok(Value::Bool(if matches!(op, BinOp::In) {
                found
            } else {
                !found
            }))
        }

        BinOp::Lt | BinOp::Le | BinOp::Gt | BinOp::Ge => {
            let ord = match (&lhs, &rhs) {
                (Value::Num(a), Value::Num(b)) => a
                    .partial_cmp(b)
                    .ok_or_else(|| EvalError::new("Cannot compare NaN"))?,
                (Value::Str(a), Value::Str(b)) => a.cmp(b),
                _ => {
                    return Err(EvalError::new(format!(
                        "Cannot compare {} and {}",
                        lhs.type_name(),
                        rhs.type_name()
                    )));
                }
            };
            let result = match op {
                BinOp::Lt => ord.is_lt(),
                BinOp::Le => ord.is_le(),
                BinOp::Gt => ord.is_gt(),
                BinOp::Ge => ord.is_ge(),
                _ => unreachable!(),
            };
            Ok(Value::Bool(result))
        }

        BinOp::And | BinOp::Or => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse_expr;

    fn eval_str(src: &str, env: &Env) -> Result<Value, EvalError> {
        let expr = parse_expr(src, 1).unwrap_or_else(|e| panic!("Parse failed for `{src}`: {e:?}"));
        eval_expr(&expr, env)
    }

    #[test]
    fn test_arithmetic_and_precedence() {
        let env = Env::new();
        assert_eq!(eval_str("1 + 2 * 3", &env), Ok(Value::Num(7.0)));
        assert_eq!(eval_str("(1 + 2) * 3", &env), Ok(Value::Num(9.0)));
        assert_eq!(eval_str("7 // 2", &env), Ok(Value::Num(3.0)));
        assert_eq!(eval_str("-7 // 2", &env), Ok(Value::Num(-4.0)));
        assert_eq!(eval_str("10 % 3", &env), Ok(Value::Num(1.0)));
        assert_eq!(eval_str("abs(-5 + 2)", &env), Ok(Value::Num(3.0)));
    }

    #[test]
    fn test_strings_lists_and_indexing() {
        let mut env = Env::new();
        env.insert(
            "grid".to_string(),
            Value::List(vec![
                Value::List(vec![Value::Num(10.0), Value::Num(20.0)]),
                Value::List(vec![Value::Num(30.0), Value::Num(40.0)]),
            ]),
        );

        assert_eq!(
            eval_str(r#""سلام " + "دنیا""#, &env),
            Ok(Value::Str("سلام دنیا".to_string()))
        );
        assert_eq!(eval_str(r#"len("سلام")"#, &env), Ok(Value::Num(4.0)));
        assert_eq!(
            eval_str(r#""سلام"[1]"#, &env),
            Ok(Value::Str("ل".to_string()))
        );
        assert_eq!(eval_str("grid[1][0] + 5", &env), Ok(Value::Num(35.0)));
        assert_eq!(
            eval_str("[1, 2] + [3]", &env),
            Ok(Value::List(vec![
                Value::Num(1.0),
                Value::Num(2.0),
                Value::Num(3.0),
            ]))
        );
    }

    #[test]
    fn test_builtins_and_short_circuit() {
        let mut env = Env::new();
        env.insert(
            "arr".to_string(),
            Value::List(vec![Value::Num(4.0), Value::Num(1.0), Value::Num(9.0)]),
        );
        env.insert("i".to_string(), Value::Num(5.0));

        assert_eq!(eval_str("min(arr)", &env), Ok(Value::Num(1.0)));
        assert_eq!(eval_str("max(10, 2, 7)", &env), Ok(Value::Num(10.0)));
        assert_eq!(eval_str("len(arr)", &env), Ok(Value::Num(3.0)));

        // نباید روی arr[5] خطا بدهد چون سمت چپ false است
        assert_eq!(
            eval_str("i < len(arr) && arr[i] == 4", &env),
            Ok(Value::Bool(false))
        );
        assert_eq!(
            eval_str("i >= len(arr) || arr[i] == 4", &env),
            Ok(Value::Bool(true))
        );
    }

    #[test]
    fn test_runtime_errors() {
        let mut env = Env::new();
        env.insert("arr".to_string(), Value::List(vec![Value::Num(1.0)]));

        for bad in [
            "10 / 0",
            "10 // 0",
            "10 % 0",
            "unknown_var + 1",
            "arr[5]",
            "arr[-1]",
            "arr[1.5]",
            "min([])",
            r#"1 + "a""#,
            "!5",
        ] {
            assert!(
                eval_str(bad, &env).is_err(),
                "باید خطای زمان اجرا می‌داد: {bad}"
            );
        }
    }
}
