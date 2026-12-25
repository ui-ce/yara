# YARA Natural Language (NL) Algorithmic Pseudocode — Language Specification

> **Version:** 1.0  
> **Implementation:** `modules/nl-engine` (Rust → WebAssembly)  
> **Parser Class:** Hand-written Top-Down Recursive Descent (LL-family: LL(1)/LL(2) expressions with bounded line-level lookahead for statements; non-LR)  
> **Execution Model:** Tracing Tree-Walking AST Interpreter (`exec.rs`, `evals.rs`, `trace.rs`)

---

## 1. Overview (English / فارسی)

YARA's **NL Engine** defines a concise, indentation-based algorithmic pseudocode language designed for Computer Science education. It bridges textbook pseudocode and executable code by providing first-class algorithmic primitives (`swap`, `push ... to ...`, `pop`, `pop_front`, inclusive `for ... to / downto`, `repeat`) while producing fine-grained execution traces that feed directly into YARA's `Recorder → Framer → Renderer` visualization pipeline.

**مرور فارسی:** زبان شبه‌کد طبیعی در موتور `NL Engine` یارا یک زبان مبتنی بر تورفتگی (مشابه شبه‌کد کتاب‌های درسی و پایتون) است که با هدف آموزش الگوریتم‌ها طراحی شده است. این زبان دستورات پایه‌ای الگوریتم‌ها مانند جابه‌جایی (`swap`)، عملیات پشته و صف (`push`، `pop`، `pop_front`) و حلقه‌های بازه‌ای فراگیر (`to` و `downto`) را به‌صورت بومی پشتیبانی می‌کند و هنگام اجرا، ردیابی گام‌به‌گام (Trace) تولید می‌کند که مستقیماً توسط پایپ‌لاین مصورسازی یارا نمایش داده می‌شود.

---

## 2. Parser Architecture & Grammar Classification

The front-end is split into two cooperative top-down recursive descent parsers with no shift-reduce (LR) tables:

1. **Statement & Block Parser (`StmtParser` — `stmt_parser.rs`):**
   - Preprocesses source text by stripping `#` comments (respecting string literals) and measuring leading indentation (`' '` = 1 column, `'\t'` = 4 columns). Blank and comment-only lines are ignored.
   - Dispatches keyword-led statements (`if`, `while`, `for`, `repeat`, `def`, `swap`, `push`, `pop`, `pop_front`, `del`, `return`, `print`, `break`, `continue`, `pass`) in **LL(1)** fashion.
   - Uses bounded single-line lookahead (outside strings and nested brackets) to distinguish assignments (`=`, `+=`, `-=`) from standalone procedure calls (`foo(...)`).
2. **Expression Parser (`ExprParser` — `parser.rs`):**
   - Scannerless **Recursive Descent** implementing an 8-level operator precedence hierarchy.
   - Left recursion is eliminated via iterative loops to preserve **left-associativity** for all binary operators; unary operators (`-`, `!`) recurse to remain **right-associative**.
   - Requires at most **LL(2)** lookahead (e.g., `//` vs `/`, `<=` vs `<`, `not in`, and `ident(` vs `ident`).

---

## 3. Lexical Structure

| Element | Rule / Format | Notes |
| :--- | :--- | :--- |
| **Comments** | `# ...` to end of line | `#` inside `'...'` or `"..."` is treated as text, not a comment. |
| **Indentation** | Leading spaces (`1`) and tabs (`4`) | Top-level statements must start at indent `0`. Indented blocks must strictly increase indent relative to their header. |
| **Identifiers** | `(Unicode_Alphabetic \| '_') (Unicode_Alphanumeric \| '_')*` | Supports Latin and Unicode letters (including Persian identifiers). |
| **Numbers** | `DIGIT+ ('.' DIGIT+)?` | Stored as IEEE-754 64-bit floating-point (`f64`). |
| **Booleans** | `true`, `false` | Lowercase keywords. |
| **Strings** | `"..."` or `'...'` | Supports escapes: `\n`, `\t`, `\r`, `\\`, `\"`, `\'`. |
| **Lists** | `[ expr, ... ]` | Heterogeneous; optional trailing comma allowed. |
| **Maps** | `{ key: val, ... }` | Supports string/numeric keys and nested values (e.g., adjacency lists); optional trailing comma allowed. |

### Reserved Keywords & Built-in Functions

- **Control Flow:** `if`, `elif`, `else`, `while`, `for`, `in`, `to`, `downto`, `repeat`, `break`, `continue`, `pass`, `def`, `return`
- **Algorithmic & I/O Primitives:** `swap`, `push`, `pop`, `pop_front`, `del`, `print`
- **Literals & Membership:** `true`, `false`, `in`, `not in`
- **Built-in Functions (non-redefinable):**
  - `len(x)` — expects exactly 1 argument (length of list, map, or string).
  - `abs(x)` — expects exactly 1 numeric argument.
  - `min(x1, ...)` — expects ≥ 1 argument.
  - `max(x1, ...)` — expects ≥ 1 argument.

---

## 4. Operator Precedence & Associativity

Ordered from **lowest** (1) to **highest** (8) precedence:

| Level | Category | Operators | Associativity |
| :---: | :--- | :--- | :--- |
| 1 | Logical OR | `\|\|` | Left |
| 2 | Logical AND | `&&` | Left |
| 3 | Comparison & Membership | `==`, `!=`, `<`, `<=`, `>`, `>=`, `in`, `not in` | Left |
| 4 | Additive | `+`, `-` | Left |
| 5 | Multiplicative | `*`, `/`, `//`, `%` | Left |
| 6 | Unary Prefix | `-`, `!` | Right |
| 7 | Postfix Indexing | `expr[expr]` | Left (chainable: `grid[i][j]`) |
| 8 | Primary | Literals, variables, calls `f(...)`, `(expr)` | — |

---

## 5. Formal Grammar (EBNF)

In the grammar below, `NEWLINE`, `INDENT`, and `DEDENT` denote indentation-sensitive block boundaries computed during line preprocessing.

```ebnf
program       ::= { stmt } ;

block         ::= INDENT stmt { stmt } DEDENT ;

stmt          ::= simple_stmt NEWLINE
                | compound_stmt ;

simple_stmt   ::= "break"
                | "continue"
                | "pass"
                | "return" [ expr ]
                | "print" expr
                | "swap" lvalue "," lvalue
                | "push" expr "to" IDENT
                | ( "pop" | "pop_front" ) IDENT
                | "del" lvalue
                | lvalue "=" ( "pop" | "pop_front" ) IDENT
                | lvalue ( "=" | "+=" | "-=" ) expr
                | call_stmt ;

compound_stmt ::= if_stmt
                | while_stmt
                | for_stmt
                | repeat_stmt
                | func_def ;

if_stmt       ::= "if" expr ":" NEWLINE block
                  { "elif" expr ":" NEWLINE block }
                  [ "else" ":" NEWLINE block ] ;

while_stmt    ::= "while" expr ":" NEWLINE block ;

for_stmt      ::= "for" IDENT "in" expr ":" NEWLINE block
                | "for" IDENT "=" expr ( "to" | "downto" ) expr ":" NEWLINE block ;

repeat_stmt   ::= "repeat" expr ":" NEWLINE block ;

func_def      ::= "def" IDENT "(" [ param_list ] ")" ":" NEWLINE block ;
param_list    ::= IDENT { "," IDENT } ;

call_stmt     ::= IDENT "(" [ arg_list ] ")" ;

lvalue        ::= IDENT { "[" expr "]" } ;

(* ---------- Expressions (Precedence Stratified) ---------- *)

expr          ::= or_expr ;
or_expr       ::= and_expr { "||" and_expr } ;
and_expr      ::= cmp_expr { "&&" cmp_expr } ;
cmp_expr      ::= add_expr { cmp_op add_expr } ;
cmp_op        ::= "==" | "!=" | "<=" | ">=" | "<" | ">" | "in" | "not" "in" ;
add_expr      ::= mul_expr { ( "+" | "-" ) mul_expr } ;
mul_expr      ::= unary_expr { ( "*" | "//" | "/" | "%" ) unary_expr } ;
unary_expr    ::= ( "-" | "!" ) unary_expr
                | postfix_expr ;
postfix_expr  ::= primary { "[" expr "]" } ;

primary       ::= NUMBER
                | "true" | "false"
                | STRING
                | list_lit
                | map_lit
                | "(" expr ")"
                | IDENT "(" [ arg_list ] ")"
                | IDENT ;

list_lit      ::= "[" [ expr { "," expr } [ "," ] ] "]" ;
map_lit       ::= "{" [ map_entry { "," map_entry } [ "," ] ] "}" ;
map_entry     ::= expr ":" expr ;
arg_list      ::= expr { "," expr } [ "," ] ;
```

---

## 6. Key Semantic Rules & Safety Guarantees

1. **Inclusive Range Loops:** `for i = a to b:` iterates $a, a+1, \dots, b$ (inclusive); `for i = a downto b:` iterates $a, a-1, \dots, b$ (inclusive).
2. **Nested Indexing on LValues:** Assignment (`=`, `+=`, `-=`), `swap`, `pop`, and `del` all accept arbitrarily nested index targets on lists and maps (e.g., `grid[0][1] = 20`, `swap scores["ali"], scores["sara"]`, `del graph[0][1]`).
3. **Functions & Lexical Scoping:**
   - Parameters must be unique identifiers; built-in names (`len`, `abs`, `min`, `max`) cannot be shadowed.
   - Function calls execute in isolated local scopes without mutating outer variables of the same name.
   - Using a function that returns no value inside an expression raises a runtime error with exact line attribution.
   - Bounded recursion depth (`max_call_depth`) and execution step limits prevent infinite loops/recursion inside the browser.
4. **Membership (`in` / `not in`):** Supported across lists (element containment), maps (key existence), and strings (substring test).
5. **Opt-in Execution Tracing:** When `with_trace()` is enabled, the interpreter records atomic `TraceEvent` objects containing source `line`, call `depth`, environment snapshot `env`, and structured `TraceAction` (`Assign`, `Swap`, `Push`, `Pop`, `Delete`, `LoopIter`, `Call`, `Return`, `Print`), enabling automatic visualization synthesis (Bar Charts, Graphs, Vertical Stacks / Call Stacks, and 2D Arrays).

---

## 7. خلاصه‌ی قواعد کلیدی به فارسی (برای مستندات پروژه پایانی)

| ساختار | نمونه در زبان یارا | توضیح و نگاشت مصورسازی |
| :--- | :--- | :--- |
| **انتساب و عملگر ترکیبی** | `x = 10`، `arr[i] += 1` | تعریف یا تغییر متغیر و عنصر آرایه/مپ |
| **جابه‌جایی بومی** | `swap arr[j], arr[j + 1]` | جابه‌جایی اتمی دو خانه همراه با هایلایت قرمز `Swapping` |
| **پشته و صف بومی** | `push v to q`، `u = pop s`، `u = pop_front q` | افزودن به انتها، برداشتن از انتها (LIFO) یا ابتدا (FIFO) |
| **حلقه‌ی بازه‌ای فراگیر** | `for i = 0 to n - 1:` / `downto` | پیمایش صعودی یا نزولی شامل هر دو کران |
| **حلقه‌ی پیمایشی و تکرار** | `for v in graph[u]:` / `repeat 3:` | پیمایش روی لیست یا کلیدهای مپ؛ تکرار به تعداد مشخص |
| **تعریف تابع و بازگشت** | `def hanoi(n, src, aux, dst):` | پشتیبانی از بازگشت همراه با نمایش عمودی `Call Stack` |
| **بررسی عضویت و حذف** | `if v not in visited:` / `del visited[0]` | بررسی عضویت در لیست/مپ/رشته و حذف متغیر یا عنصر |

---

## 8. Complete Illustrative Example (BFS on Adjacency Map)

```python
graph = {0: [1, 2], 1: [3, 4], 2: [5], 3: [], 4: [5], 5: []}
visited = {0: true}
q = [0]
order = []

while len(q) > 0:
    u = pop_front q
    push u to order
    for v in graph[u]:
        if v not in visited:
            visited[v] = true
            push v to q

print order
return order
```
