use crate::ast::{Expr, IfBranch, LValue, Stmt, StmtKind};
use crate::parser::{ExprParser, ParserError};

struct SourceLine<'a> {
    line: usize,
    indent: usize,
    text: &'a str,
}

pub fn parse_program(source: &str) -> Result<Vec<Stmt>, ParserError> {
    let lines = preprocess_lines(source);
    let mut parser = StmtParser { lines, idx: 0 };
    if parser.lines.is_empty() {
        return Ok(Vec::new());
    }
    if parser.lines[0].indent != 0 {
        return Err(err(
            parser.lines[0].line,
            "Unexpected indentation at start of program",
        ));
    }
    parser.parse_block(0)
}

fn err(line: usize, msg: impl Into<String>) -> ParserError {
    ParserError {
        message: msg.into(),
        line: Some(line),
    }
}

fn parse_expr(src: &str, line: usize) -> Result<Expr, ParserError> {
    let trimmed = src.trim();
    if trimmed.is_empty() {
        return Err(err(line, "Expected expression"));
    }
    ExprParser::new(trimmed, line).parse()
}

fn is_ident_start(ch: char) -> bool {
    ch.is_alphabetic() || ch == '_'
}

fn is_ident_char(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_'
}

fn is_valid_ident(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) if is_ident_start(first) => chars.all(is_ident_char),
        _ => false,
    }
}

fn strip_comment(raw: &str) -> &str {
    let mut in_string: Option<char> = None;
    let mut escaped = false;

    for (i, ch) in raw.char_indices() {
        if let Some(q) = in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == q {
                in_string = None;
            }
        } else {
            match ch {
                '"' | '\'' => in_string = Some(ch),
                '#' => return &raw[..i],
                _ => {}
            }
        }
    }
    raw
}

fn count_indent(raw: &str) -> usize {
    let mut indent = 0;
    for ch in raw.chars() {
        match ch {
            ' ' => indent += 1,
            '\t' => indent += 4,
            _ => break,
        }
    }
    indent
}

fn preprocess_lines(source: &str) -> Vec<SourceLine<'_>> {
    let mut out = Vec::new();
    for (idx, raw_line) in source.lines().enumerate() {
        let without_comment = strip_comment(raw_line);
        let text = without_comment.trim();
        if text.is_empty() {
            continue;
        }
        out.push(SourceLine {
            line: idx + 1,
            indent: count_indent(without_comment),
            text,
        });
    }
    out
}

fn strip_kw<'a>(s: &'a str, kw: &str) -> Option<&'a str> {
    let rest = s.strip_prefix(kw)?;
    match rest.chars().next() {
        Some(ch) if is_ident_char(ch) => None,
        _ => Some(rest),
    }
}

fn strip_trailing_colon(s: &str, line: usize) -> Result<&str, ParserError> {
    s.trim_end()
        .strip_suffix(':')
        .map(str::trim)
        .ok_or_else(|| err(line, "Expected ':' at end of header"))
}

fn find_top_level_char(s: &str, target: char) -> Option<usize> {
    let mut in_string: Option<char> = None;
    let mut escaped = false;
    let mut depth = 0usize;

    for (i, ch) in s.char_indices() {
        if let Some(q) = in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == q {
                in_string = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => in_string = Some(ch),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            c if depth == 0 && c == target => return Some(i),
            _ => {}
        }
    }
    None
}

fn find_top_level_keyword(s: &str, kw: &str, find_last: bool) -> Option<usize> {
    let mut in_string: Option<char> = None;
    let mut escaped = false;
    let mut depth = 0usize;
    let mut found = None;

    for (i, ch) in s.char_indices() {
        if let Some(q) = in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == q {
                in_string = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => in_string = Some(ch),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            _ if depth == 0 && s[i..].starts_with(kw) => {
                let left_ok = i == 0 || !s[..i].chars().next_back().is_some_and(is_ident_char);
                let end = i + kw.len();
                let right_ok =
                    end == s.len() || !s[end..].chars().next().is_some_and(is_ident_char);
                if left_ok && right_ok {
                    if find_last {
                        found = Some(i);
                    } else {
                        return Some(i);
                    }
                }
            }
            _ => {}
        }
    }
    found
}

#[derive(Clone, Copy)]
enum AssignOp {
    Assign,
    AddAssign,
    SubAssign,
}

fn find_top_level_assign(s: &str) -> Option<(AssignOp, usize, usize)> {
    let mut in_string: Option<char> = None;
    let mut escaped = false;
    let mut depth = 0usize;

    for (i, ch) in s.char_indices() {
        if let Some(q) = in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == q {
                in_string = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => in_string = Some(ch),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            _ if depth == 0 => {
                let rest = &s[i..];
                if rest.starts_with("+=") {
                    return Some((AssignOp::AddAssign, i, 2));
                }
                if rest.starts_with("-=") {
                    return Some((AssignOp::SubAssign, i, 2));
                }
                if ch == '=' {
                    let prev = s[..i].chars().next_back();
                    let next = s[i + 1..].chars().next();
                    if !matches!(prev, Some('!' | '<' | '>' | '=' | '+' | '-')) && next != Some('=')
                    {
                        return Some((AssignOp::Assign, i, 1));
                    }
                }
            }
            _ => {}
        }
    }
    None
}

fn parse_lvalue(raw: &str, line: usize) -> Result<LValue, ParserError> {
    let s = raw.trim();
    let mut chars = s.char_indices();
    match chars.next() {
        Some((_, ch)) if is_ident_start(ch) => {}
        _ => return Err(err(line, format!("Invalid assignment target: '{s}'"))),
    }

    let mut name_end = s.len();
    for (i, ch) in chars {
        if !is_ident_char(ch) {
            name_end = i;
            break;
        }
    }

    let name = &s[..name_end];
    let mut rest = s[name_end..].trim();
    if rest.is_empty() {
        return Ok(LValue::Var(name.to_string()));
    }

    let mut indices = Vec::new();
    while !rest.is_empty() {
        if !rest.starts_with('[') {
            return Err(err(line, format!("Invalid assignment target: '{s}'")));
        }

        let mut close_pos = None;
        let mut depth = 0usize;
        let mut in_string: Option<char> = None;
        let mut escaped = false;

        for (i, ch) in rest.char_indices() {
            if let Some(q) = in_string {
                if escaped {
                    escaped = false;
                } else if ch == '\\' {
                    escaped = true;
                } else if ch == q {
                    in_string = None;
                }
                continue;
            }
            match ch {
                '"' | '\'' => in_string = Some(ch),
                '[' => depth += 1,
                ']' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        close_pos = Some(i);
                        break;
                    }
                }
                _ => {}
            }
        }

        let end = close_pos
            .ok_or_else(|| err(line, format!("Unclosed '[' in assignment target: '{s}'")))?;
        let inner = &rest[1..end];
        indices.push(parse_expr(inner, line)?);
        rest = rest[end + 1..].trim_start();
    }

    Ok(LValue::Index {
        name: name.to_string(),
        indices,
    })
}

struct StmtParser<'a> {
    lines: Vec<SourceLine<'a>>,
    idx: usize,
}

impl<'a> StmtParser<'a> {
    fn parse_block(&mut self, expected_indent: usize) -> Result<Vec<Stmt>, ParserError> {
        let mut stmts = Vec::new();
        while self.idx < self.lines.len() {
            let cur_indent = self.lines[self.idx].indent;
            let cur_line = self.lines[self.idx].line;

            if cur_indent < expected_indent {
                break;
            }
            if cur_indent > expected_indent {
                return Err(err(cur_line, "Unexpected indentation"));
            }

            stmts.push(self.parse_stmt(expected_indent)?);
        }
        Ok(stmts)
    }

    fn parse_def(&mut self, rest: &str, indent: usize, line: usize) -> Result<Stmt, ParserError> {
        let header = strip_trailing_colon(rest, line)?;
        let open = header
            .find('(')
            .ok_or_else(|| err(line, "Expected '(' in function definition"))?;
        if !header.ends_with(')') {
            return Err(err(line, "Expected ')' in function definition"));
        }

        let name = header[..open].trim();
        if !is_valid_ident(name) {
            return Err(err(line, format!("Invalid function name: '{name}'")));
        }
        if matches!(name, "len" | "abs" | "min" | "max") {
            return Err(err(
                line,
                format!("Cannot redefine built-in function '{name}'"),
            ));
        }

        let params_src = header[open + 1..header.len() - 1].trim();
        let mut params = Vec::new();
        if !params_src.is_empty() {
            for raw_param in params_src.split(',') {
                let p = raw_param.trim();
                if !is_valid_ident(p) {
                    return Err(err(line, format!("Invalid parameter name: '{p}'")));
                }
                if params.iter().any(|existing| existing == p) {
                    return Err(err(line, format!("Duplicate parameter name: '{p}'")));
                }
                params.push(p.to_string());
            }
        }

        let body = self.parse_indented_body(indent, line)?;
        Ok(Stmt {
            line,
            kind: StmtKind::FuncDef {
                name: name.to_string(),
                params,
                body,
            },
        })
    }

    fn parse_indented_body(
        &mut self,
        parent_indent: usize,
        header_line: usize,
    ) -> Result<Vec<Stmt>, ParserError> {
        if self.idx >= self.lines.len() || self.lines[self.idx].indent <= parent_indent {
            return Err(err(header_line, "Expected an indented block"));
        }
        let child_indent = self.lines[self.idx].indent;
        self.parse_block(child_indent)
    }

    fn parse_stmt(&mut self, indent: usize) -> Result<Stmt, ParserError> {
        let line = self.lines[self.idx].line;
        let text = self.lines[self.idx].text;
        self.idx += 1;

        if let Some(rest) = strip_kw(text, "break") {
            if !rest.trim().is_empty() {
                return Err(err(line, "Unexpected tokens after 'break'"));
            }
            return Ok(Stmt {
                line,
                kind: StmtKind::Break,
            });
        }
        if let Some(rest) = strip_kw(text, "continue") {
            if !rest.trim().is_empty() {
                return Err(err(line, "Unexpected tokens after 'continue'"));
            }
            return Ok(Stmt {
                line,
                kind: StmtKind::Continue,
            });
        }
        if let Some(rest) = strip_kw(text, "pass") {
            if !rest.trim().is_empty() {
                return Err(err(line, "Unexpected tokens after 'pass'"));
            }
            return Ok(Stmt {
                line,
                kind: StmtKind::Pass,
            });
        }

        if let Some(rest) = strip_kw(text, "return") {
            let trimmed = rest.trim();
            let value = if trimmed.is_empty() {
                None
            } else {
                Some(parse_expr(trimmed, line)?)
            };
            return Ok(Stmt {
                line,
                kind: StmtKind::Return(value),
            });
        }
        if let Some(rest) = strip_kw(text, "print") {
            let expr = parse_expr(rest, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::Print(expr),
            });
        }

        if let Some(rest) = strip_kw(text, "if") {
            return self.parse_if(rest, indent, line);
        }
        if strip_kw(text, "elif").is_some() {
            return Err(err(line, "'elif' without matching 'if'"));
        }
        if strip_kw(text, "else").is_some() {
            return Err(err(line, "'else' without matching 'if'"));
        }
        if let Some(rest) = strip_kw(text, "def") {
            return self.parse_def(rest, indent, line);
        }
        if let Some(rest) = strip_kw(text, "while") {
            let cond_src = strip_trailing_colon(rest, line)?;
            let cond = parse_expr(cond_src, line)?;
            let body = self.parse_indented_body(indent, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::While { cond, body },
            });
        }
        if let Some(rest) = strip_kw(text, "repeat") {
            let count_src = strip_trailing_colon(rest, line)?;
            let count = parse_expr(count_src, line)?;
            let body = self.parse_indented_body(indent, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::Repeat { count, body },
            });
        }
        if let Some(rest) = strip_kw(text, "for") {
            return self.parse_for(rest, indent, line);
        }

        if let Some(rest) = strip_kw(text, "swap") {
            return parse_swap(rest, line);
        }
        if let Some(rest) = strip_kw(text, "push") {
            return parse_push(rest, line);
        }
        if let Some(rest) = strip_kw(text, "pop_front") {
            return parse_pop_standalone(rest, true, line);
        }
        if let Some(rest) = strip_kw(text, "pop") {
            return parse_pop_standalone(rest, false, line);
        }
        if let Some(rest) = strip_kw(text, "del") {
            if rest.trim().is_empty() {
                return Err(err(line, "Expected target after 'del'"));
            }
            let target = parse_lvalue(rest, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::Delete { target },
            });
        }

        if let Some((op, pos, op_len)) = find_top_level_assign(text) {
            let lhs = &text[..pos];
            let rhs = text[pos + op_len..].trim();
            let target = parse_lvalue(lhs, line)?;

            let kind = match op {
                AssignOp::AddAssign => StmtKind::AddAssign {
                    target,
                    delta: parse_expr(rhs, line)?,
                },
                AssignOp::SubAssign => StmtKind::SubAssign {
                    target,
                    delta: parse_expr(rhs, line)?,
                },
                AssignOp::Assign => {
                    if let Some(pop_rest) = strip_kw(rhs, "pop_front") {
                        let list = parse_list_name(pop_rest, line)?;
                        StmtKind::Pop {
                            list,
                            into: Some(target),
                            from_front: true,
                        }
                    } else if let Some(pop_rest) = strip_kw(rhs, "pop") {
                        let list = parse_list_name(pop_rest, line)?;
                        StmtKind::Pop {
                            list,
                            into: Some(target),
                            from_front: false,
                        }
                    } else {
                        StmtKind::Assign {
                            target,
                            value: parse_expr(rhs, line)?,
                        }
                    }
                }
            };

            return Ok(Stmt { line, kind });
        }
        if looks_like_call(text) {
            if let Expr::Call { name, args } = parse_expr(text, line)? {
                return Ok(Stmt {
                    line,
                    kind: StmtKind::Call { name, args },
                });
            }
        }
        Err(err(line, format!("Unrecognized statement: '{text}'")))
    }

    fn parse_if(
        &mut self,
        first_rest: &str,
        indent: usize,
        first_line: usize,
    ) -> Result<Stmt, ParserError> {
        let cond_src = strip_trailing_colon(first_rest, first_line)?;
        let cond = parse_expr(cond_src, first_line)?;
        let body = self.parse_indented_body(indent, first_line)?;

        let mut branches = vec![IfBranch {
            line: first_line,
            cond,
            body,
        }];
        let mut else_body = Vec::new();

        while self.idx < self.lines.len() && self.lines[self.idx].indent == indent {
            let next_line = self.lines[self.idx].line;
            let next_text = self.lines[self.idx].text;

            if let Some(elif_rest) = strip_kw(next_text, "elif") {
                self.idx += 1;
                let elif_cond_src = strip_trailing_colon(elif_rest, next_line)?;
                let elif_cond = parse_expr(elif_cond_src, next_line)?;
                let elif_body = self.parse_indented_body(indent, next_line)?;
                branches.push(IfBranch {
                    line: next_line,
                    cond: elif_cond,
                    body: elif_body,
                });
            } else if let Some(else_rest) = strip_kw(next_text, "else") {
                self.idx += 1;
                let before_colon = strip_trailing_colon(else_rest, next_line)?;
                if !before_colon.is_empty() {
                    return Err(err(next_line, "Unexpected tokens after 'else'"));
                }
                else_body = self.parse_indented_body(indent, next_line)?;
                break;
            } else {
                break;
            }
        }

        Ok(Stmt {
            line: first_line,
            kind: StmtKind::If {
                branches,
                else_body,
            },
        })
    }

    fn parse_for(&mut self, rest: &str, indent: usize, line: usize) -> Result<Stmt, ParserError> {
        let header = strip_trailing_colon(rest, line)?;
        let mut chars = header.char_indices();
        match chars.next() {
            Some((_, ch)) if is_ident_start(ch) => {}
            _ => return Err(err(line, "Expected loop variable name after 'for'")),
        }

        let mut var_end = header.len();
        for (i, ch) in chars {
            if !is_ident_char(ch) {
                var_end = i;
                break;
            }
        }

        let var = header[..var_end].to_string();
        let after_var = header[var_end..].trim_start();

        if let Some(iter_src) = strip_kw(after_var, "in") {
            let iterable = parse_expr(iter_src, line)?;
            let body = self.parse_indented_body(indent, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::ForEach {
                    var,
                    iterable,
                    body,
                },
            });
        }

        if let Some(range_src) = after_var.strip_prefix('=') {
            let (start_src, end_src, descending) =
                if let Some(pos) = find_top_level_keyword(range_src, "downto", false) {
                    (&range_src[..pos], &range_src[pos + 6..], true)
                } else if let Some(pos) = find_top_level_keyword(range_src, "to", false) {
                    (&range_src[..pos], &range_src[pos + 2..], false)
                } else {
                    return Err(err(line, "Expected 'to' or 'downto' in 'for' range header"));
                };

            let start = parse_expr(start_src, line)?;
            let end = parse_expr(end_src, line)?;
            let body = self.parse_indented_body(indent, line)?;
            return Ok(Stmt {
                line,
                kind: StmtKind::ForRange {
                    var,
                    start,
                    end,
                    descending,
                    body,
                },
            });
        }

        Err(err(line, "Expected 'in' or '=' after loop variable"))
    }
}

fn looks_like_call(s: &str) -> bool {
    let mut chars = s.char_indices();
    match chars.next() {
        Some((_, ch)) if is_ident_start(ch) => {}
        _ => return false,
    }
    let mut name_end = s.len();
    for (i, ch) in chars {
        if !is_ident_char(ch) {
            name_end = i;
            break;
        }
    }
    s[name_end..].trim_start().starts_with('(')
}

fn parse_swap(rest: &str, line: usize) -> Result<Stmt, ParserError> {
    let trimmed = rest.trim();
    let comma = find_top_level_char(trimmed, ',')
        .ok_or_else(|| err(line, "swap expects two targets separated by ','"))?;
    let left = &trimmed[..comma];
    let right = &trimmed[comma + 1..];
    if find_top_level_char(right, ',').is_some() {
        return Err(err(line, "swap expects exactly two targets"));
    }
    Ok(Stmt {
        line,
        kind: StmtKind::Swap {
            a: parse_lvalue(left, line)?,
            b: parse_lvalue(right, line)?,
        },
    })
}

fn parse_push(rest: &str, line: usize) -> Result<Stmt, ParserError> {
    let trimmed = rest.trim();
    let to_pos = find_top_level_keyword(trimmed, "to", true)
        .ok_or_else(|| err(line, "push syntax: 'push <value> to <list>'"))?;
    let value_src = &trimmed[..to_pos];
    let list_src = &trimmed[to_pos + 2..];
    let value = parse_expr(value_src, line)?;
    let list = parse_list_name(list_src, line)?;
    Ok(Stmt {
        line,
        kind: StmtKind::Push { list, value },
    })
}

fn parse_list_name(raw: &str, line: usize) -> Result<String, ParserError> {
    let name = raw.trim();
    if !is_valid_ident(name) {
        return Err(err(
            line,
            format!("Expected list variable name, got '{name}'"),
        ));
    }
    Ok(name.to_string())
}

fn parse_pop_standalone(rest: &str, from_front: bool, line: usize) -> Result<Stmt, ParserError> {
    let list = parse_list_name(rest, line)?;
    Ok(Stmt {
        line,
        kind: StmtKind::Pop {
            list,
            into: None,
            from_front,
        },
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::evals::Value;
    use crate::exec::Executor;

    fn run_source(code: &str) -> (Executor, Option<Value>) {
        let stmts = parse_program(code).unwrap_or_else(|e| panic!("Parse failed: {e:?}"));
        let mut exec = Executor::new();
        let ret = exec
            .run(&stmts)
            .unwrap_or_else(|e| panic!("Exec failed: {e}"));
        (exec, ret)
    }

    #[test]
    fn test_bubble_sort_end_to_end() {
        let code = r#"
# مرتب‌سازی حبابی با سینتکس جدید
arr = [5, 2, 9, 1, 5, 6]
n = len(arr)

for i = 0 to n - 1:
    for j = 0 to n - i - 2:
        if arr[j] > arr[j + 1]:
            swap arr[j], arr[j + 1]

print arr
"#;
        let (exec, ret) = run_source(code);
        assert_eq!(ret, None);
        assert_eq!(exec.output, vec!["[1, 2, 5, 5, 6, 9]"]);
    }

    #[test]
    fn test_all_statements_end_to_end() {
        let code = r#"
q = []
for k = 3 downto 1:
    push k * 10 to q

first = pop_front q   # 30
last = pop q          # 10
mid = pop q           # 20

total = 0
for x in [first, mid, last]:
    if x == 20:
        continue
    elif x == 10:
        total += x
        break
    else:
        total += x

repeat 3:
    total -= 1

print "label # not comment"
return total
"#;
        let (exec, ret) = run_source(code);
        // first (30) + last (10) - 3 = 37
        assert_eq!(ret, Some(Value::Num(37.0)));
        assert_eq!(exec.output, vec!["label # not comment"]);
    }

    #[test]
    fn test_while_pass_and_swap_with_nested_comma() {
        let code = r#"
a = [10, 20, 30]
i = 0
while i < 2:
    if i == 0:
        swap a[min(0, 1)], a[max(1, 2)]
    else:
        pass
    i += 1
print a
"#;
        let (exec, _) = run_source(code);
        assert_eq!(exec.output, vec!["[30, 20, 10]"]);
    }

    #[test]
    fn test_syntax_errors_report_line_numbers() {
        let cases = [
            ("if x > 0\n    print x", 1),
            ("if true:\nprint 1", 1),
            ("elif true:\n    pass", 1),
            ("else:\n    pass", 1),
            ("  x = 1", 1),
            ("swap a", 1),
            ("push 5", 1),
            ("for i = 0 10:\n    pass", 1),
            ("x = 1\n    y = 2", 2),
        ];
        for (bad, expected_line) in cases {
            let e = parse_program(bad).expect_err(&format!("باید خطا می‌داد:\n{bad}"));
            assert_eq!(e.line, Some(expected_line), "شماره خط اشتباه برای:\n{bad}");
        }
    }
    #[test]
    fn test_nested_index_assignment_and_swap() {
        let code = [
            "grid = [[1, 2], [3, 4]]",
            "grid[0][1] = 20",
            "grid[1][0] += 7",
            "swap grid[0][0], grid[1][1]",
            "q = [99]",
            "grid[0][1] = pop q",
            "print grid",
        ]
        .join("\n");
        let (exec, _) = run_source(&code);
        assert_eq!(exec.output, vec!["[[4, 99], [10, 1]]"]);
    }
    #[test]
    fn test_functions_recursion_and_scoping() {
        let code = [
            "def fib(n):",
            "    if n <= 1:",
            "        return n",
            "    return fib(n - 1) + fib(n - 2)",
            "",
            "def greet(name):",
            "    x = 999",
            "    print \"hi \" + name",
            "",
            "x = 42",
            "greet(\"Mahdi\")",
            "print fib(7)",
            "print x",
        ]
        .join("\n");

        let (exec, _) = run_source(&code);
        assert_eq!(exec.output, vec!["hi Mahdi", "13", "42"]);
    }

    #[test]
    fn test_function_errors_and_recursion_limit() {
        let inf = ["def boom(n):", "    return boom(n + 1)", "x = boom(0)"].join("\n");
        let stmts = parse_program(&inf).unwrap();
        let mut exec = Executor::new().with_max_call_depth(20);
        let err = exec.run(&stmts).unwrap_err();
        assert!(err.message.contains("recursion depth"));

        let void_in_expr = ["def say():", "    print 1", "x = say()"].join("\n");
        let stmts2 = parse_program(&void_in_expr).unwrap();
        let mut exec2 = Executor::new();
        let err2 = exec2.run(&stmts2).unwrap_err();
        assert_eq!(err2.line, Some(3));
        assert!(err2.message.contains("did not return a value"));

        let bad_arity = ["def add(a, b):", "    return a + b", "print add(1)"].join("\n");
        let stmts3 = parse_program(&bad_arity).unwrap();
        let mut exec3 = Executor::new();
        let err3 = exec3.run(&stmts3).unwrap_err();
        assert_eq!(err3.line, Some(3));
        assert!(err3.message.contains("expects 2"));
    }
    #[test]
    fn test_maps_nested_mutations_and_iteration() {
        let code = [
            "scores = {\"ali\": 10, \"sara\": 20}",
            "scores[\"reza\"] = 30",
            "scores[\"ali\"] += 5",
            "swap scores[\"ali\"], scores[\"sara\"]",
            "print len(scores)",
            "print scores",
            "",
            "keys_out = []",
            "for k in scores:",
            "    push k to keys_out",
            "print keys_out",
            "",
            "# مپ با کلید عددی و لیست تودرتو (مثل لیست مجاورت گراف)",
            "graph = {0: [1, 2], 1: [2]}",
            "graph[0][1] = 9",
            "graph[2] = []",
            "print graph",
        ]
        .join("\n");

        let (exec, _) = run_source(&code);
        assert_eq!(
            exec.output,
            vec![
                "3",
                "{ali: 20, reza: 30, sara: 15}",
                "[ali, reza, sara]",
                "{0: [1, 9], 1: [2], 2: []}",
            ]
        );
    }
    #[test]
    fn test_membership_delete_and_bfs() {
        let code = [
            "graph = {0: [1, 2], 1: [3], 2: [3], 3: []}",
            "visited = {0: true}",
            "q = [0]",
            "order = []",
            "",
            "while len(q) > 0:",
            "    u = pop_front q",
            "    push u to order",
            "    for v in graph[u]:",
            "        if v not in visited:",
            "            visited[v] = true",
            "            push v to q",
            "",
            "print order",
            "print 3 in order",
            "print \"bc\" in \"abcd\"",
            "",
            "del visited[0]",
            "del order[0]",
            "del graph[0][1]",
            "print 0 in visited",
            "print order",
            "print graph[0]",
        ]
        .join("\n");

        let (exec, _) = run_source(&code);
        assert_eq!(
            exec.output,
            vec!["[0, 1, 2, 3]", "true", "true", "false", "[1, 2, 3]", "[1]",]
        );
    }
    #[test]
    fn test_trace_bubble_sort_and_opt_in() {
        use crate::trace::{format_trace, TraceAction};

        let code = [
            "arr = [3, 1, 2]",
            "for i = 0 to 2:",
            "    for j = 0 to 1 - i:",
            "        if arr[j] > arr[j + 1]:",
            "            swap arr[j], arr[j + 1]",
        ]
        .join("\n");

        let stmts = parse_program(&code).unwrap();

        // در حالت عادی trace باید خالی بماند
        let mut plain = Executor::new();
        plain.run(&stmts).unwrap();
        assert!(plain.trace.is_empty());

        // با with_trace تمام swapها و وضعیت آرایه ثبت می‌شوند
        let mut traced = Executor::new().with_trace();
        traced.run(&stmts).unwrap();

        let swaps: Vec<(usize, &str, &str)> = traced
            .trace
            .iter()
            .filter_map(|e| match &e.action {
                TraceAction::Swap { a, b } => Some((e.line, a.as_str(), b.as_str())),
                _ => None,
            })
            .collect();

        assert_eq!(
            swaps,
            vec![(5, "arr[0]", "arr[1]"), (5, "arr[1]", "arr[2]")]
        );

        let last_swap = traced
            .trace
            .iter()
            .rev()
            .find(|e| matches!(e.action, TraceAction::Swap { .. }))
            .unwrap();
        assert_eq!(
            last_swap.env.get("arr"),
            Some(&Value::List(vec![
                Value::Num(1.0),
                Value::Num(2.0),
                Value::Num(3.0),
            ]))
        );

        let rendered = format_trace(&traced.trace);
        assert!(rendered.contains("swap arr[0], arr[1]"));
        assert!(rendered.contains("swap arr[1], arr[2]"));
    }

    #[test]
    fn test_trace_recursion_and_list_mutations() {
        use crate::trace::TraceAction;

        let code = [
            "def fact(n):",
            "    if n <= 1:",
            "        return 1",
            "    return n * fact(n - 1)",
            "",
            "r = fact(3)",
            "xs = []",
            "push r to xs",
            "v = pop xs",
            "del r",
        ]
        .join("\n");

        let stmts = parse_program(&code).unwrap();
        let mut exec = Executor::new().with_trace();
        exec.run(&stmts).unwrap();

        let call_depths: Vec<usize> = exec
            .trace
            .iter()
            .filter_map(|e| match &e.action {
                TraceAction::Call { name, .. } if name == "fact" => Some(e.depth),
                _ => None,
            })
            .collect();
        assert_eq!(call_depths, vec![1, 2, 3]);

        let return_vals: Vec<Option<Value>> = exec
            .trace
            .iter()
            .filter_map(|e| match &e.action {
                TraceAction::Return {
                    name: Some(n),
                    value,
                } if n == "fact" => Some(value.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(
            return_vals,
            vec![
                Some(Value::Num(1.0)),
                Some(Value::Num(2.0)),
                Some(Value::Num(6.0)),
            ]
        );

        assert!(exec.trace.iter().any(|e| matches!(
            &e.action,
            TraceAction::Push { list, value } if list == "xs" && *value == Value::Num(6.0)
        )));
        assert!(exec.trace.iter().any(|e| matches!(
            &e.action,
            TraceAction::Pop { list, into: Some(dst), value, .. }
                if list == "xs" && dst == "v" && *value == Value::Num(6.0)
        )));
        assert!(exec.trace.iter().any(|e| matches!(
            &e.action,
            TraceAction::Delete { target } if target == "r"
        )));
    }
}
