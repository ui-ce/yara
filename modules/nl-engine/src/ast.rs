#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnaryOp {
    Neg,
    Not,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    FloorDiv,
    Mod,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    And,
    Or,
    In,
    NotIn,
}
#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Number(f64),
    Bool(bool),
    Str(String),
    List(Vec<Expr>),
    Var(String),
    Index {
        target: Box<Expr>,
        index: Box<Expr>,
    },
    Len(Box<Expr>),
    Min(Vec<Expr>),
    Max(Vec<Expr>),
    Abs(Box<Expr>),
    Unary {
        op: UnaryOp,
        expr: Box<Expr>,
    },
    Binary {
        op: BinOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Call {
        name: String,
        args: Vec<Expr>,
    },
    Map(Vec<(Expr, Expr)>),
}
#[derive(Debug, Clone, PartialEq)]
pub enum LValue {
    Var(String),
    Index { name: String, indices: Vec<Expr> },
}

#[derive(Debug, Clone, PartialEq)]
pub struct IfBranch {
    pub line: usize,
    pub cond: Expr,
    pub body: Vec<Stmt>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum StmtKind {
    Assign {
        target: LValue,
        value: Expr,
    },
    AddAssign {
        target: LValue,
        delta: Expr,
    },
    SubAssign {
        target: LValue,
        delta: Expr,
    },
    Swap {
        a: LValue,
        b: LValue,
    },
    Push {
        list: String,
        value: Expr,
    },
    Pop {
        list: String,
        into: Option<LValue>,
        from_front: bool,
    },
    If {
        branches: Vec<IfBranch>,
        else_body: Vec<Stmt>,
    },
    While {
        cond: Expr,
        body: Vec<Stmt>,
    },
    ForRange {
        var: String,
        start: Expr,
        end: Expr,
        descending: bool,
        body: Vec<Stmt>,
    },
    ForEach {
        var: String,
        iterable: Expr,
        body: Vec<Stmt>,
    },
    Repeat {
        count: Expr,
        body: Vec<Stmt>,
    },
    FuncDef {
        name: String,
        params: Vec<String>,
        body: Vec<Stmt>,
    },
    Call {
        name: String,
        args: Vec<Expr>,
    },
    Delete {
        target: LValue,
    },
    Break,
    Continue,
    Return(Option<Expr>),
    Print(Expr),
    Pass,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stmt {
    pub line: usize,
    pub kind: StmtKind,
}
