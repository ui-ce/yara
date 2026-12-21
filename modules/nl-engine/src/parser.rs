use crate::ast::{BinOp, Expr, UnaryOp};

#[derive(Debug, Clone, PartialEq)]
pub struct ParserError {
    pub message: String,
    pub line: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct ExprParser<'a> {
    line: usize,
    pos: usize,
    input: &'a str,
}

pub fn parse_expr(input: &str, line: usize) -> Result<Expr, ParserError> {
    ExprParser::new(input, line).parse()
}

impl<'a> ExprParser<'a> {
    pub fn new(input: &'a str, line: usize) -> Self {
        Self {
            input,
            pos: 0,
            line,
        }
    }

    fn rest(&self) -> &'a str {
        &self.input[self.pos..]
    }

    fn skip_ws(&mut self) {
        let r = self.rest();
        let ws = r.len() - r.trim_start().len();
        self.pos += ws;
    }

    fn eat_keyword(&mut self, kw: &str) -> bool {
        self.skip_ws();
        let r = self.rest();
        if !r.starts_with(kw) {
            return false;
        }
        let after = &r[kw.len()..];
        if let Some(ch) = after.chars().next() {
            if ch.is_alphanumeric() || ch == '_' {
                return false;
            }
        }
        self.pos += kw.len();
        true
    }

    fn parse_number(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        let r = self.rest();
        let mut end = 0;
        let mut seen_dot = false;

        for ch in r.chars() {
            if ch.is_ascii_digit() {
                end += 1;
            } else if ch == '.' && !seen_dot {
                seen_dot = true;
                end += 1;
            } else {
                break;
            }
        }
        let cut = &r[..end];
        let float = cut.parse::<f64>().map_err(|_| ParserError {
            message: "Invalid input".to_string(),
            line: Some(self.line),
        })?;
        self.pos += end;
        Ok(Expr::Number(float))
    }

    fn parse_ident(&mut self) -> Result<String, ParserError> {
        self.skip_ws();
        let r = self.rest();
        let mut end = 0;
        for ch in r.chars() {
            let valid = if end == 0 {
                ch.is_alphabetic() || ch == '_'
            } else {
                ch.is_alphanumeric() || ch == '_'
            };

            if valid {
                end += ch.len_utf8();
            } else {
                break;
            }
        }
        if end == 0 {
            Err(ParserError {
                message: "Could not parse this expression".to_string(),
                line: Some(self.line),
            })
        } else {
            let result = r[0..end].to_string();
            self.pos += end;
            Ok(result)
        }
    }

    fn parse_primary(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        match self.rest().chars().next() {
            Some('"' | '\'') => self.parse_string(),
            Some('[') => self.parse_list(),
            Some('{') => self.parse_map(),
            Some(ch) if ch.is_ascii_digit() => self.parse_number(),
            Some('(') => {
                self.pos += 1;
                let expr = self.parse_or()?;
                self.skip_ws();
                match self.rest().chars().next() {
                    Some(')') => {
                        self.pos += 1;
                        Ok(expr)
                    }
                    _ => Err(ParserError {
                        message: "Expected ')' but there is invalid character".to_string(),
                        line: Some(self.line),
                    }),
                }
            }
            Some(ch) if ch.is_alphabetic() || ch == '_' => {
                let name = self.parse_ident()?;
                match name.as_str() {
                    "true" => Ok(Expr::Bool(true)),
                    "false" => Ok(Expr::Bool(false)),
                    _ => {
                        self.skip_ws();
                        if self.rest().starts_with('(') {
                            self.parse_call(&name)
                        } else {
                            Ok(Expr::Var(name))
                        }
                    }
                }
            }
            Some(ch) => Err(ParserError {
                message: format!("Unexpected character: '{ch}'"),
                line: Some(self.line),
            }),
            None => Err(ParserError {
                message: "Unexpected end of expression".to_string(),
                line: Some(self.line),
            }),
        }
    }

    fn parse_unary(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        match self.rest().chars().next() {
            Some('-') => {
                self.pos += 1;
                let operand = self.parse_unary()?;
                Ok(Expr::Unary {
                    op: UnaryOp::Neg,
                    expr: Box::new(operand),
                })
            }
            Some('!') => {
                self.pos += 1;
                let operand = self.parse_unary()?;
                Ok(Expr::Unary {
                    op: UnaryOp::Not,
                    expr: Box::new(operand),
                })
            }
            _ => self.parse_postfix(),
        }
    }

    fn parse_mul(&mut self) -> Result<Expr, ParserError> {
        let mut left = self.parse_unary()?;
        loop {
            self.skip_ws();
            let (op, len) = match self.rest().as_bytes() {
                [b'*', ..] => (BinOp::Mul, 1),
                [b'/', b'/', ..] => (BinOp::FloorDiv, 2),
                [b'/', ..] => (BinOp::Div, 1),
                [b'%', ..] => (BinOp::Mod, 1),
                _ => break,
            };
            self.pos += len;
            let right = self.parse_unary()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_add(&mut self) -> Result<Expr, ParserError> {
        let mut left = self.parse_mul()?;
        loop {
            self.skip_ws();
            let op = match self.rest().chars().next() {
                Some('+') => BinOp::Add,
                Some('-') => BinOp::Sub,
                _ => break,
            };
            self.pos += 1;
            let right = self.parse_mul()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_cmp(&mut self) -> Result<Expr, ParserError> {
        let mut left = self.parse_add()?;
        loop {
            self.skip_ws();
            let op = if self.eat_keyword("in") {
                BinOp::In
            } else {
                let saved = self.pos;
                if self.eat_keyword("not") && self.eat_keyword("in") {
                    BinOp::NotIn
                } else {
                    self.pos = saved;
                    let (op, len) = match self.rest().as_bytes() {
                        [b'=', b'=', ..] => (BinOp::Eq, 2),
                        [b'!', b'=', ..] => (BinOp::Ne, 2),
                        [b'<', b'=', ..] => (BinOp::Le, 2),
                        [b'>', b'=', ..] => (BinOp::Ge, 2),
                        [b'<', ..] => (BinOp::Lt, 1),
                        [b'>', ..] => (BinOp::Gt, 1),
                        _ => break,
                    };
                    self.pos += len;
                    op
                }
            };
            let right = self.parse_add()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_and(&mut self) -> Result<Expr, ParserError> {
        let mut left = self.parse_cmp()?;
        loop {
            self.skip_ws();
            let (op, len) = match self.rest().as_bytes() {
                [b'&', b'&', ..] => (BinOp::And, 2),
                _ => break,
            };
            self.pos += len;
            let right = self.parse_cmp()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_or(&mut self) -> Result<Expr, ParserError> {
        let mut left = self.parse_and()?;
        loop {
            self.skip_ws();
            let (op, len) = match self.rest().as_bytes() {
                [b'|', b'|', ..] => (BinOp::Or, 2),
                _ => break,
            };
            self.pos += len;
            let right = self.parse_and()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    pub fn parse(&mut self) -> Result<Expr, ParserError> {
        let expr = self.parse_or()?;
        self.skip_ws();
        if self.rest().is_empty() {
            Ok(expr)
        } else {
            Err(ParserError {
                message: format!("Unexpected input: {}", self.rest()),
                line: Some(self.line),
            })
        }
    }

    fn parse_string(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        let quote = match self.rest().chars().next() {
            Some(q @ ('"' | '\'')) => {
                self.pos += 1;
                q
            }
            _ => {
                return Err(ParserError {
                    message: "Expected string literal".to_string(),
                    line: Some(self.line),
                });
            }
        };

        let mut out = String::new();
        loop {
            match self.rest().chars().next() {
                Some(ch) if ch == quote => {
                    self.pos += 1;
                    return Ok(Expr::Str(out));
                }
                Some('\\') => {
                    self.pos += 1;
                    let escaped = match self.rest().chars().next() {
                        Some('n') => '\n',
                        Some('t') => '\t',
                        Some('r') => '\r',
                        Some('\\') => '\\',
                        Some('"') => '"',
                        Some('\'') => '\'',
                        Some(other) => {
                            return Err(ParserError {
                                message: format!("Unknown escape sequence: \\{other}"),
                                line: Some(self.line),
                            });
                        }
                        None => {
                            return Err(ParserError {
                                message: "Unterminated string".to_string(),
                                line: Some(self.line),
                            });
                        }
                    };
                    self.pos += 1;
                    out.push(escaped);
                }
                Some(ch) => {
                    if ch == '\n' {
                        self.line += 1;
                    }
                    self.pos += ch.len_utf8();
                    out.push(ch);
                }
                None => {
                    return Err(ParserError {
                        message: "Unterminated string".to_string(),
                        line: Some(self.line),
                    });
                }
            }
        }
    }

    fn parse_list(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        if !self.rest().starts_with('[') {
            return Err(ParserError {
                message: "Expected '['".to_string(),
                line: Some(self.line),
            });
        }
        self.pos += 1;
        self.skip_ws();
        let mut items = Vec::new();

        if self.rest().starts_with(']') {
            self.pos += 1;
            return Ok(Expr::List(items));
        }
        loop {
            let item = self.parse_or()?;
            items.push(item);
            self.skip_ws();
            match self.rest().chars().next() {
                Some(',') => {
                    self.pos += 1;
                    self.skip_ws();
                    if self.rest().starts_with(']') {
                        self.pos += 1;
                        return Ok(Expr::List(items));
                    }
                }
                Some(']') => {
                    self.pos += 1;
                    return Ok(Expr::List(items));
                }
                _ => {
                    return Err(ParserError {
                        message: "Expected ',' or ']' in list".to_string(),
                        line: Some(self.line),
                    });
                }
            }
        }
    }

    fn parse_map(&mut self) -> Result<Expr, ParserError> {
        self.skip_ws();
        if !self.rest().starts_with('{') {
            return Err(ParserError {
                message: "Expected '{'".to_string(),
                line: Some(self.line),
            });
        }
        self.pos += 1;
        self.skip_ws();
        let mut entries = Vec::new();

        if self.rest().starts_with('}') {
            self.pos += 1;
            return Ok(Expr::Map(entries));
        }

        loop {
            let key = self.parse_or()?;
            self.skip_ws();
            if !self.rest().starts_with(':') {
                return Err(ParserError {
                    message: "Expected ':' after map key".to_string(),
                    line: Some(self.line),
                });
            }
            self.pos += 1;

            let val = self.parse_or()?;
            entries.push((key, val));
            self.skip_ws();

            match self.rest().chars().next() {
                Some(',') => {
                    self.pos += 1;
                    self.skip_ws();
                    if self.rest().starts_with('}') {
                        self.pos += 1;
                        return Ok(Expr::Map(entries));
                    }
                }
                Some('}') => {
                    self.pos += 1;
                    return Ok(Expr::Map(entries));
                }
                _ => {
                    return Err(ParserError {
                        message: "Expected ',' or '}' in map".to_string(),
                        line: Some(self.line),
                    });
                }
            }
        }
    }

    fn parse_postfix(&mut self) -> Result<Expr, ParserError> {
        let mut expr = self.parse_primary()?;

        loop {
            self.skip_ws();
            if self.rest().starts_with('[') {
                self.pos += 1;
                let index = self.parse_or()?;
                self.skip_ws();

                if !self.rest().starts_with(']') {
                    return Err(ParserError {
                        message: "Expected ']' after index expression".to_string(),
                        line: Some(self.line),
                    });
                }
                self.pos += 1;

                expr = Expr::Index {
                    target: Box::new(expr),
                    index: Box::new(index),
                };
            } else {
                break;
            }
        }

        Ok(expr)
    }

    fn parse_args(&mut self) -> Result<Vec<Expr>, ParserError> {
        self.skip_ws();
        if !self.rest().starts_with('(') {
            return Err(ParserError {
                message: "Expected '('".to_string(),
                line: Some(self.line),
            });
        }
        self.pos += 1;
        self.skip_ws();

        let mut args = Vec::new();
        if self.rest().starts_with(')') {
            self.pos += 1;
            return Ok(args);
        }

        loop {
            let arg = self.parse_or()?;
            args.push(arg);
            self.skip_ws();

            match self.rest().chars().next() {
                Some(',') => {
                    self.pos += 1;
                    self.skip_ws();
                    if self.rest().starts_with(')') {
                        self.pos += 1;
                        return Ok(args);
                    }
                }
                Some(')') => {
                    self.pos += 1;
                    return Ok(args);
                }
                _ => {
                    return Err(ParserError {
                        message: "Expected ',' or ')' in argument list".to_string(),
                        line: Some(self.line),
                    });
                }
            }
        }
    }

    fn parse_call(&mut self, name: &str) -> Result<Expr, ParserError> {
        let mut args = self.parse_args()?;
        match name {
            "len" => {
                if args.len() != 1 {
                    return Err(ParserError {
                        message: format!("len() expects 1 argument, got {}", args.len()),
                        line: Some(self.line),
                    });
                }
                Ok(Expr::Len(Box::new(args.pop().unwrap())))
            }
            "abs" => {
                if args.len() != 1 {
                    return Err(ParserError {
                        message: format!("abs() expects 1 argument, got {}", args.len()),
                        line: Some(self.line),
                    });
                }
                Ok(Expr::Abs(Box::new(args.pop().unwrap())))
            }
            "min" => {
                if args.is_empty() {
                    return Err(ParserError {
                        message: "min() expects at least 1 argument".to_string(),
                        line: Some(self.line),
                    });
                }
                Ok(Expr::Min(args))
            }
            "max" => {
                if args.is_empty() {
                    return Err(ParserError {
                        message: "max() expects at least 1 argument".to_string(),
                        line: Some(self.line),
                    });
                }
                Ok(Expr::Max(args))
            }
            _ => Ok(Expr::Call {
                name: name.to_string(),
                args,
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_raw(input: &str) -> Result<Expr, ParserError> {
        let mut parser = ExprParser::new(input, 1);
        parser.parse()
    }

    fn to_sexpr(expr: &Expr) -> String {
        match expr {
            Expr::Number(n) => format!("{n}"),
            Expr::Bool(b) => format!("{b}"),
            Expr::Str(s) => format!("{s:?}"),
            Expr::Var(s) => s.clone(),
            Expr::List(items) => {
                let inner = items.iter().map(to_sexpr).collect::<Vec<_>>().join(" ");
                format!("[{inner}]")
            }
            Expr::Map(entries) => {
                if entries.is_empty() {
                    "(map)".to_string()
                } else {
                    let parts = entries
                        .iter()
                        .map(|(k, v)| format!("({} {})", to_sexpr(k), to_sexpr(v)))
                        .collect::<Vec<_>>()
                        .join(" ");
                    format!("(map {parts})")
                }
            }
            Expr::Index { target, index } => {
                format!("(index {} {})", to_sexpr(target), to_sexpr(index))
            }
            Expr::Len(e) => format!("(len {})", to_sexpr(e)),
            Expr::Abs(e) => format!("(abs {})", to_sexpr(e)),
            Expr::Min(args) => {
                let inner = args.iter().map(to_sexpr).collect::<Vec<_>>().join(" ");
                format!("(min {inner})")
            }
            Expr::Max(args) => {
                let inner = args.iter().map(to_sexpr).collect::<Vec<_>>().join(" ");
                format!("(max {inner})")
            }
            Expr::Unary { op, expr } => {
                let sym = match op {
                    UnaryOp::Neg => "-",
                    UnaryOp::Not => "!",
                };
                format!("({sym} {})", to_sexpr(expr))
            }
            Expr::Binary { op, left, right } => {
                let sym = match op {
                    BinOp::Add => "+",
                    BinOp::Sub => "-",
                    BinOp::Mul => "*",
                    BinOp::Div => "/",
                    BinOp::FloorDiv => "//",
                    BinOp::Mod => "%",
                    BinOp::Eq => "==",
                    BinOp::Ne => "!=",
                    BinOp::Lt => "<",
                    BinOp::Le => "<=",
                    BinOp::Gt => ">",
                    BinOp::Ge => ">=",
                    BinOp::And => "&&",
                    BinOp::Or => "||",
                    BinOp::In => "in",
                    BinOp::NotIn => "not_in",
                };
                format!("({sym} {} {})", to_sexpr(left), to_sexpr(right))
            }
            Expr::Call { name, args } => {
                if args.is_empty() {
                    format!("(call {name})")
                } else {
                    let parts = args.iter().map(to_sexpr).collect::<Vec<_>>().join(" ");
                    format!("(call {name} {parts})")
                }
            }
        }
    }

    fn parse_sexpr(input: &str) -> String {
        let ast = parse_raw(input)
            .unwrap_or_else(|e| panic!("انتظار پارس موفق برای `{input}` داشتیم، خطا داد: {e:?}"));
        to_sexpr(&ast)
    }

    #[test]
    fn test_full_precedence_ladder() {
        assert_eq!(
            parse_sexpr("a || b && c == d + e * -f"),
            "(|| a (&& b (== c (+ d (* e (- f))))))"
        );
        assert_eq!(parse_sexpr("a && b || c"), "(|| (&& a b) c)");
        assert_eq!(parse_sexpr("1 + 2 * 3"), "(+ 1 (* 2 3))");
        assert_eq!(parse_sexpr("1 * 2 + 3 * 4"), "(+ (* 1 2) (* 3 4))");
    }

    #[test]
    fn test_left_associativity() {
        assert_eq!(parse_sexpr("20 / 5 / 2"), "(/ (/ 20 5) 2)");
        assert_eq!(parse_sexpr("10 - 3 - 2"), "(- (- 10 3) 2)");
        assert_eq!(parse_sexpr("10 - 3 + 2"), "(+ (- 10 3) 2)");
        assert_eq!(parse_sexpr("a && b && c"), "(&& (&& a b) c)");
        assert_eq!(parse_sexpr("a || b || c"), "(|| (|| a b) c)");
        assert_eq!(parse_sexpr("a == b != c"), "(!= (== a b) c)");
    }

    #[test]
    fn test_unary_chains_and_tight_operators() {
        assert_eq!(parse_sexpr("--5"), "(- (- 5))");
        assert_eq!(parse_sexpr("!!flag"), "(! (! flag))");
        assert_eq!(parse_sexpr("-!x"), "(- (! x))");
        assert_eq!(parse_sexpr("2 * -3"), "(* 2 (- 3))");
        assert_eq!(parse_sexpr("1--2"), "(- 1 (- 2))");
        assert_eq!(
            parse_sexpr("a<=b&&c>=d||e!=!f"),
            "(|| (&& (<= a b) (>= c d)) (!= e (! f)))"
        );
        assert_eq!(parse_sexpr("a<b&&c>d"), "(&& (< a b) (> c d))");
        assert_eq!(parse_sexpr("10 // 3 * 2 % 4"), "(% (* (// 10 3) 2) 4)");
        assert_eq!(parse_sexpr("20 / 4 // 2"), "(// (/ 20 4) 2)");
    }

    #[test]
    fn test_builtin_functions() {
        assert_eq!(parse_sexpr("len(arr)"), "(len arr)");
        assert_eq!(parse_sexpr("abs(-x + 1)"), "(abs (+ (- x) 1))");
        assert_eq!(parse_sexpr("min(a, b, c)"), "(min a b c)");
        assert_eq!(parse_sexpr("max([1, 2, 3])"), "(max [1 2 3])");
        assert_eq!(
            parse_sexpr("len(grid[0]) + abs(-5)"),
            "(+ (len (index grid 0)) (abs (- 5)))"
        );
        assert_eq!(parse_sexpr("min(a, b)[0]"), "(index (min a b) 0)");
        assert_eq!(parse_sexpr("foo(1, 2)"), "(call foo 1 2)");
        assert_eq!(parse_sexpr("bar()"), "(call bar)");

        for bad in [
            "len()",
            "len(a, b)",
            "abs()",
            "abs(1, 2)",
            "min()",
            "max()",
            "len(a",
            "min(1 2)",
        ] {
            assert!(parse_raw(bad).is_err(), "نباید قبول می‌شد: {bad}");
        }
    }

    #[test]
    fn test_lists() {
        assert_eq!(parse_sexpr("[]"), "[]");
        assert_eq!(parse_sexpr("[1, 2, 3]"), "[1 2 3]");
        assert_eq!(
            parse_sexpr("[1 + 2, a && b, \"hi\"]"),
            "[(+ 1 2) (&& a b) \"hi\"]"
        );
        assert_eq!(parse_sexpr("[[1, 2], [], [3]]"), "[[1 2] [] [3]]");
        assert_eq!(parse_sexpr("[1, 2,]"), "[1 2]");

        for bad in ["[", "[1, 2", "[1 2]", "[,1]", "[1,,2]"] {
            assert!(parse_raw(bad).is_err(), "نباید قبول می‌شد: {bad}");
        }
    }

    #[test]
    fn test_maps() {
        assert_eq!(parse_sexpr("{}"), "(map)");
        assert_eq!(
            parse_sexpr(r#"{"a": 1, "b": 2}"#),
            r#"(map ("a" 1) ("b" 2))"#
        );
        assert_eq!(
            parse_sexpr(r#"{0: [1, 2], 1: {"x": true},}"#),
            r#"(map (0 [1 2]) (1 (map ("x" true))))"#
        );
        assert_eq!(
            parse_sexpr(r#"{"a": 1}["a"]"#),
            r#"(index (map ("a" 1)) "a")"#
        );

        for bad in [
            "{",
            r#"{"a"}"#,
            r#"{"a":}"#,
            r#"{"a": 1 "b": 2}"#,
            "{: 1}",
            r#"{"a": 1,, "b": 2}"#,
        ] {
            assert!(parse_raw(bad).is_err(), "نباید قبول می‌شد: {bad}");
        }
    }

    #[test]
    fn test_indexing() {
        assert_eq!(parse_sexpr("arr[0]"), "(index arr 0)");
        assert_eq!(parse_sexpr("grid[i][j]"), "(index (index grid i) j)");
        assert_eq!(parse_sexpr("arr[i + 1]"), "(index arr (+ i 1))");
        assert_eq!(parse_sexpr("-arr[0]"), "(- (index arr 0))");
        assert_eq!(parse_sexpr("!flags[i]"), "(! (index flags i))");
        assert_eq!(parse_sexpr("a[b[0]] + 1"), "(+ (index a (index b 0)) 1)");
        assert_eq!(parse_sexpr("[10, 20][1]"), "(index [10 20] 1)");

        for bad in ["arr[]", "arr[1", "arr[1, 2]", "arr[1]]"] {
            assert!(parse_raw(bad).is_err(), "نباید قبول می‌شد: {bad}");
        }
    }

    #[test]
    fn test_parentheses_and_messy_whitespace() {
        assert_eq!(parse_sexpr("(((42)))"), "42");
        assert_eq!(parse_sexpr("(1 + 2) * (3 + 4)"), "(* (+ 1 2) (+ 3 4))");
        assert_eq!(
            parse_sexpr("!(a || b) && (c + (d - e))"),
            "(&& (! (|| a b)) (+ c (- d e)))"
        );
        assert_eq!(
            parse_sexpr("  \n\t ( 1 \n + \t 2 ) * 3 \n  "),
            "(* (+ 1 2) 3)"
        );
    }

    #[test]
    fn test_strings() {
        assert_eq!(parse_sexpr(r#""hello""#), r#""hello""#);
        assert_eq!(parse_sexpr(r#"'it\'s ok'"#), r#""it's ok""#);
        assert_eq!(parse_sexpr(r#""سلام\nدنیا""#), r#""سلام\nدنیا""#);
        assert_eq!(parse_sexpr(r#""a" + "b""#), r#"(+ "a" "b")"#);

        for bad in [r#""unterminated"#, r#""abc\"#, r#""bad \q escape""#] {
            assert!(parse_raw(bad).is_err(), "نباید قبول می‌شد: {bad}");
        }
    }

    #[test]
    fn test_syntax_errors_must_fail() {
        let bad_inputs = [
            "",
            "   \n\t  ",
            "()",
            "(1 + 2",
            "((1 + 2)",
            "1 + 2)",
            ")",
            "1 +",
            "a &&",
            "a ||",
            "!",
            "-",
            "1 * / 2",
            "1 + * 2",
            "a & b",
            "a | b",
            "a = b",
            "1 + 2 extra",
            "1 2",
        ];

        for input in bad_inputs {
            let res = parse_raw(input);
            assert!(
                res.is_err(),
                "ورودی غلط `{input}` نباید قبول می‌شد ولی خروجی داد: {res:?}"
            );
        }
    }
    #[test]
    fn test_membership_operators() {
        assert_eq!(parse_sexpr("x in arr"), "(in x arr)");
        assert_eq!(parse_sexpr("x not in visited"), "(not_in x visited)");
        assert_eq!(
            parse_sexpr("a + 1 in arr && b not in m"),
            "(&& (in (+ a 1) arr) (not_in b m))"
        );
        // کلماتی که با in یا not شروع می‌شوند نباید بشکنند
        assert_eq!(parse_sexpr("index == note"), "(== index note)");
    }
}
