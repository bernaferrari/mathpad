import { ExecutionLimitError } from "./limits"

/** Pure syntax parsing. Unit lookup is supplied by the evaluator. */
// Parser
type TokenType =
  | "number"
  | "string"
  | "identifier"
  | "operator"
  | "lparen"
  | "rparen"
  | "lbracket"
  | "rbracket"
  | "lbrace"
  | "rbrace"
  | "comma"
  | "semicolon"
  | "colon"
  | "pipe"
  | "dot"
  | "eof"
interface Token {
  start: number
  type: TokenType
  value?: string
  num?: number
  /** End of a real source number's spelling, exponent included — never set on synthesized tokens. */
  numberEnd?: number
  /** A line break before the token cannot imply multiplication. */
  newline?: boolean
  /** whitespace immediately before this token */
  spaced?: boolean
}
export type AstNode =
  | { type: "number"; value: number; literal?: string }
  | { type: "string"; value: string }
  | { type: "identifier"; name: string; /** written right after a value: prefer unit meaning */ unit?: boolean }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "comparison"; operands: AstNode[]; operators: string[] }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "postfix"; op: "!" | "%"; expr: AstNode }
  | { type: "convert"; expr: AstNode; unit: string; keyword: string }
  | { type: "call"; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: { key: string; value: AstNode }[] }
  | { type: "pipe"; left: AstNode; right: AstNode }
  | { type: "member"; object: AstNode; property: string }
  | { type: "index"; object: AstNode; index: AstNode }
  | { type: "invocation"; callee: AstNode; args: AstNode[] }

export type AstNodeOf<T extends AstNode["type"]> = Extract<AstNode, { type: T }>

/** A matrix row or list literal: `[1, 2]`. */
export function isArrayNode(node: AstNode): node is AstNodeOf<"array"> {
  return node.type === "array"
}

/**
 * Where the source grouped an expression in typed parentheses — parse-time
 * metadata for typesetting only, keyed by the node the group wraps. Never
 * part of the AST itself, so evaluation, simplification and JSON are unchanged.
 */
export type SourceGroups = WeakMap<AstNode, { open: number; close: number }[]>
export type SourceCalls = WeakMap<AstNode, { start: number; nameEnd: number; end?: number }>
/** Exact source span of each real numeric literal, keyed by its AST node — parse-time metadata for typesetting only. */
export type SourceNumbers = WeakMap<AstNode, { start: number; end: number }>

function isPercentExpression(node: AstNode): boolean {
  return (
    (node.type === "postfix" && node.op === "%") ||
    (node.type === "binary" &&
      (node.op === "+" || node.op === "-") &&
      isPercentExpression(node.left) &&
      isPercentExpression(node.right))
  )
}

/** In `150 + 10%` the right operand is relative to 150. A sum of percentages stays a sum. */
export function relativePercentOperand(node: Extract<AstNode, { type: "binary" }>): AstNode | undefined {
  if (
    (node.op === "+" || node.op === "-") &&
    node.right.type === "postfix" &&
    node.right.op === "%" &&
    !isPercentExpression(node.left)
  )
    return node.right.expr
}

/** Spelled-out names students reach for, as the built-in they mean. */
const CALL_ALIASES: Record<string, string> = {
  derivative: "deriv",
  differentiate: "deriv",
  integral: "integrate",
  antiderivative: "integrate",
  average: "mean",
  squareroot: "sqrt",
  cases: "piecewise",
  arcsin: "asin",
  arccos: "acos",
  arctan: "atan",
}

/** Keep the source name on the AST so notebook definitions can shadow built-ins. */
export function builtinCallName(name: string): string {
  const lower = name.toLowerCase()
  return Object.hasOwn(CALL_ALIASES, lower) ? CALL_ALIASES[lower] : lower
}

const PAPER_FUNCTIONS = new Set([
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "sinh",
  "cosh",
  "tanh",
  "ln",
  "log",
  "sqrt",
  "cbrt",
  "exp",
  "abs",
])

/** Typed or pasted Greek letters name the same value as their spelled form: `θ` is `theta`. */
const GREEK_NAMES: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ι: "iota",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  ρ: "rho",
  σ: "sigma",
  τ: "tau",
  υ: "upsilon",
  φ: "phi",
  ϕ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
  ϑ: "theta",
  Γ: "Gamma",
  Δ: "Delta",
  Θ: "Theta",
  Λ: "Lambda",
  Ξ: "Xi",
  Σ: "Sigma",
  Φ: "Phi",
  Ψ: "Psi",
  Ω: "Omega",
}

const OPERATOR_ALIASES: Record<string, string> = {
  "·": "*",
  "×": "*",
  "÷": "/",
  "−": "-",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
}

export function tokenize(input: string): Token[] {
  if (input.length > 100_000) throw new ExecutionLimitError("Expression is too long (max 100,000 characters)")
  const tokens: Token[] = []
  let i = 0
  const last = () => tokens[tokens.length - 1]
  let pendingSpace = false
  let nesting = 0
  let pendingNewline = false
  let tokenStart = 0
  const push = (token: Omit<Token, "start">) => {
    const t: Token = { ...token, start: tokenStart }
    if (tokens.length >= 10_000) throw new ExecutionLimitError("Expression has too many tokens (max 10,000)")
    if (["lparen", "lbracket", "lbrace"].includes(t.type)) nesting++
    else if (["rparen", "rbracket", "rbrace"].includes(t.type)) nesting--
    if (nesting > 128) throw new ExecutionLimitError("Expression is too deeply nested (max 128)")
    if (pendingSpace) t.spaced = true
    if (pendingNewline) t.newline = true
    pendingNewline = false
    pendingSpace = false
    tokens.push(t)
  }
  while (i < input.length) {
    tokenStart = i
    const ch = input[i]
    if (/\s/.test(ch)) {
      pendingSpace = true
      if (ch === "\n") pendingNewline = true
      i++
      continue
    }
    const two = input.substr(i, 2)
    // Trailing comments
    if (two === "//" || ch === "#") {
      while (i < input.length && input[i] !== "\n") i++
      continue
    }
    if (two === "..") {
      push({ type: "operator", value: ".." })
      i += 2
      continue
    }
    if (two === "**") {
      push({ type: "operator", value: "^" })
      i += 2
      continue
    }
    if (["==", "!=", ">=", "<=", "=>", "&&", "||"].includes(two)) {
      push({ type: "operator", value: two })
      i += 2
      continue
    }
    const startsNumber =
      /[0-9]/.test(ch) ||
      (ch === "." &&
        /[0-9]/.test(input[i + 1] ?? "") &&
        !(last() && ["identifier", "rparen", "rbracket"].includes(last().type)))
    if (startsNumber) {
      let v = ""
      let dots = 0
      while (i < input.length && /[0-9._]/.test(input[i])) {
        if (input[i] === ".") {
          if (input[i + 1] === ".") break // range operator
          dots++
        }
        if (input[i] !== "_") v += input[i]
        i++
      }
      if (dots > 1) throw new Error(`Invalid number "${v}"`)
      // Scientific notation: 1e3, 2.5e-3, 1E+5
      const exp = input.slice(i).match(/^[eE][+-]?[0-9]+/)
      if (exp) {
        v += exp[0]
        i += exp[0].length
      }
      const num = parseFloat(v)
      if (!Number.isFinite(num)) throw new Error(`The number ${v} is too large (overflow)`)
      push({ type: "number", num, value: v, numberEnd: i })
      continue
    }
    if (ch === ".") {
      push({ type: "dot", value: "." })
      i++
      continue
    }
    if ("()[]{}|:,;".includes(ch)) {
      const types: Record<string, TokenType> = {
        "(": "lparen",
        ")": "rparen",
        "[": "lbracket",
        "]": "rbracket",
        "{": "lbrace",
        "}": "rbrace",
        "|": "pipe",
        ":": "colon",
        ",": "comma",
        ";": "semicolon",
      }
      push({ type: types[ch], value: ch })
      i++
      continue
    }
    if ("$€£".includes(ch)) {
      push({ type: "identifier", value: ch })
      i++
      continue
    }
    if (ch === "°") {
      // °C / °F / °K, or a bare degree sign (angle)
      const m = input.slice(i + 1).match(/^([CFK])(?![A-Za-z0-9_])/)
      if (m) {
        push({ type: "identifier", value: m[1] })
        i += 2
      } else {
        push({ type: "identifier", value: "deg" })
        i++
      }
      continue
    }
    if (ch === "√") {
      push({ type: "operator", value: "√" })
      i++
      continue
    }
    if (ch === "²" || ch === "³") {
      // x² / m³ write like paper: a power of two or three.
      push({ type: "operator", value: "^" })
      push({ type: "number", num: ch === "²" ? 2 : 3, value: ch === "²" ? "2" : "3" })
      i++
      continue
    }
    if (OPERATOR_ALIASES[ch]) {
      push({ type: "operator", value: OPERATOR_ALIASES[ch] })
      i++
      continue
    }
    if ("+-*/^%><=!".includes(ch)) {
      push({ type: "operator", value: ch })
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      let v = ""
      i++
      while (i < input.length && input[i] !== ch) {
        if (input[i] === "\\" && i + 1 < input.length) {
          const escaped = input[i + 1]
          const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", "\\": "\\", '"': '"', "'": "'" }
          // Preserve unknown escapes, e.g. LaTeX commands and file paths.
          v += Object.hasOwn(escapes, escaped) ? escapes[escaped] : "\\" + escaped
          i += 2
        } else v += input[i++]
      }
      if (i >= input.length) throw new Error("Missing closing quote")
      i++
      push({ type: "string", value: v })
      continue
    }
    if (ch === "π" || ch === "∞") {
      push({ type: "identifier", value: ch })
      i++
      continue
    }
    const inConversionTarget = (): boolean => {
      for (let j = tokens.length - 1; j >= 0; j--) {
        const t = tokens[j]
        if (t.type === "identifier" && /^(in|to|as)$/i.test(t.value ?? "")) return true
        if (
          t.type === "number" ||
          t.type === "identifier" ||
          t.type === "lparen" ||
          t.type === "rparen" ||
          (t.type === "operator" && ["*", "/", "^", "-"].includes(t.value ?? ""))
        )
          continue
        return false
      }
      return false
    }
    if (
      ch === "Ω" &&
      (last()?.type === "number" || (last()?.type === "rparen" && pendingSpace) || inConversionTarget())
    ) {
      push({ type: "identifier", value: "Ω" }) // 5 Ω, (2 + 3) Ω, or "in 1/Ω" — the ohm
      i++
      continue
    }
    if (Object.hasOwn(GREEK_NAMES, ch)) {
      // `θ`, `θ2`, `θ_0`: the glyph spells its name, any suffix stays.
      let v = GREEK_NAMES[ch]
      i++
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++]
      push({ type: "identifier", value: v })
      continue
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let v = ""
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) v += input[i++]
      const lv = v.toLowerCase()
      if (lv === "and") push({ type: "operator", value: "&&" })
      else if (lv === "or") push({ type: "operator", value: "||" })
      else if (lv === "xor") push({ type: "operator", value: "xor" })
      else if (lv === "not") push({ type: "operator", value: "not" })
      else if (lv === "mod") push({ type: "operator", value: "mod" })
      else push({ type: "identifier", value: v })
      continue
    }
    throw new Error(`Unexpected character "${ch}"`)
  }
  push({ type: "eof" })
  return tokens
}

const CONVERSION_WORDS = new Set(["in", "to", "as"])
const TERMINATORS = new Set<TokenType>(["eof", "rparen", "rbracket", "rbrace", "comma", "semicolon", "pipe"])

function precedence(op: string): number | null {
  switch (op) {
    case "=>":
      return 0.01
    case "=":
      return 0.05
    case "||":
      return 0.1
    case "xor":
      return 0.15
    case "&&":
      return 0.2
    case "==":
    case "!=":
    case ">":
    case "<":
    case ">=":
    case "<=":
      return 0.5
    case "..":
      return 0.6
    case "+":
    case "-":
      return 2
    case "*":
    case "/":
    case "%":
    case "mod":
      return 3
    case "^":
      return 4
  }
  return null
}

function describeToken(t: Token): string {
  if (t.type === "eof") return "end of line"
  if (t.type === "number") return String(t.num)
  return `"${t.value}"`
}

const endsConversion = (token: Token | undefined) =>
  !token || TERMINATORS.has(token.type) || (token.type === "operator" && token.value === "=>")

/**
 * Scan a compound unit expression (`m`, `km/hr`, `m^2`, `kg*m/s^2`, `1/s`,
 * `J/(kg*K)`) starting at `start`. Returns the token count, or 0 when the
 * tokens don't form a complete unit expression.
 */
function scanCompoundUnit(tokens: readonly Token[], start: number): number {
  let i = start
  const scanFactor = (): boolean => {
    const t = tokens[i]
    if (!t) return false
    if (t.type === "lparen") {
      i++
      if (!scanExpr()) return false
      if (tokens[i]?.type !== "rparen") return false
      i++
    } else if (t.type === "identifier") {
      if (CONVERSION_WORDS.has(t.value!.toLowerCase())) return false
      i++
    } else if (t.type === "number" && t.num === 1) {
      i++
    } else return false
    // Optional exponent: ^ 2, ^ -1, or a bare integer power token.
    if (tokens[i]?.type === "operator" && tokens[i]?.value === "^") {
      const caret = i
      i++
      let sign = 1
      if (tokens[i]?.type === "operator" && tokens[i]?.value === "-") {
        sign = -1
        i++
      }
      const exponent = tokens[i]
      if (exponent?.type !== "number" || !Number.isInteger(exponent.num! * sign)) {
        i = caret
        return true
      }
      i++
    }
    return true
  }
  const scanExpr = (): boolean => {
    if (!scanFactor()) return false
    while (true) {
      const op = tokens[i]
      if (op?.type === "operator" && (op.value === "*" || op.value === "/")) {
        const save = i
        i++
        if (!scanFactor()) {
          i = save
          return true
        }
        continue
      }
      return true
    }
  }
  if (!scanExpr()) return 0
  return i - start
}

/** Length of a conversion suffix starting at the given token. */
export function conversionTokenCount(tokens: readonly Token[], index: number): number {
  const keyword = tokens[index]
  if (keyword?.type !== "identifier" || !CONVERSION_WORDS.has(keyword.value!.toLowerCase())) return 0
  const count = scanCompoundUnit(tokens, index + 1)
  if (!count) return 0
  if (!endsConversion(tokens[index + 1 + count])) return 0
  return 1 + count
}

/** Rebuild the unit string (`kg*m/s^2`) from scanned conversion tokens. */
export function conversionUnitString(tokens: readonly Token[], start: number, count: number): string {
  let out = ""
  for (let k = start; k < start + count; k++) {
    const t = tokens[k]
    if (t.type === "identifier" || t.type === "operator") out += t.value
    else if (t.type === "number") out += t.value ?? String(t.num)
    else if (t.type === "lparen") out += "("
    else if (t.type === "rparen") out += ")"
  }
  return out
}

/** Indexed sums and products bind the second argument within their body. */
export function indexedSeriesVariable(
  name: string,
  args: AstNode[],
  isBound: (name: string) => boolean,
): string | undefined {
  if ((name !== "sum" && name !== "prod") || args.length !== 4 || args[1].type !== "identifier") return undefined
  const variable = args[1].name
  return !isBound(variable) || mentionsIdentifier(args[0], variable) ? variable : undefined
}

export function mentionsIdentifier(node: AstNode, name: string): boolean {
  if (node.type === "identifier") return node.name === name
  return Object.values(node).some((value) =>
    Array.isArray(value)
      ? value.some((child) => child && typeof child === "object" && mentionsIdentifier(child as AstNode, name))
      : !!value && typeof value === "object" && mentionsIdentifier(value as AstNode, name),
  )
}

export function parseExpression(
  input: string,
  expressionUnit: (name: string, afterNumber: boolean) => string | null,
  groups?: SourceGroups,
  calls?: SourceCalls,
  numbers?: SourceNumbers,
): AstNode {
  const tokens = tokenize(input)
  // The exact literal node for a real source number: same AST shape as before,
  // plus the parse-time span metadata typesetting uses for draggable digits.
  const numericNode = (token: Token, keepLiteral = true): AstNode => {
    const node: AstNode = { type: "number", value: token.num!, ...(keepLiteral ? { literal: token.value } : {}) }
    if (token.numberEnd !== undefined) numbers?.set(node, { start: token.start, end: token.numberEnd })
    return node
  }
  let idx = 0
  const curr = () => tokens[idx] || { type: "eof" as TokenType }
  const peek = (k: number) => tokens[idx + k] || { type: "eof" as TokenType }
  const next = () => tokens[idx++]
  const match = (t: string) => curr().type === t || curr().value === t
  const consume = (t: string) => (match(t) ? next() : null)
  const expect = (t: TokenType, what: string) => {
    if (curr().type === t) return next()
    if (curr().type === "eof") throw new Error(`Missing ${what}`)
    throw new Error(`Expected ${what} but found ${describeToken(curr())}`)
  }
  const conversionLength = () => conversionTokenCount(tokens, idx)

  const parseArgs = (closer: TokenType, what: string): AstNode[] => {
    const args: AstNode[] = []
    if (curr().type !== closer) {
      do args.push(pipe())
      while (consume("comma"))
    }
    expect(closer, what)
    return args
  }

  /**
   * `%` attached to a value (`10%`) is a percent sign — unless an operand
   * directly follows (`10%3`). A spaced `%` (`7 % 3`, `7 % -3`) is modulo.
   * `of` always makes it a percent: `20 % of 150`.
   */
  const percentAhead = () => {
    if (!(curr().type === "operator" && curr().value === "%")) return false
    const n = peek(1)
    if (n.type === "identifier" && (n.value!.toLowerCase() === "of" || tipAhead(1))) return true
    if (curr().spaced) return false
    if (n.type === "identifier") return CONVERSION_WORDS.has(n.value!.toLowerCase()) || !!expressionUnit(n.value!, true)
    return !["number", "lparen", "lbracket", "string"].includes(n.type)
  }

  const tipAhead = (offset = 0) =>
    peek(offset).value?.toLowerCase() === "tip" && peek(offset + 1).value?.toLowerCase() === "on"

  const prim = (): AstNode => {
    const t = curr()
    let node: AstNode
    if (t.type === "number") {
      node = numericNode(next())
    } else if (t.type === "string") {
      next()
      node = { type: "string", value: t.value! }
    } else if (t.type === "identifier") {
      const name = next().value!
      if ("$€£".includes(name) && curr().type === "number") {
        // $5 → 5 usd
        node = {
          type: "binary",
          op: "*",
          left: numericNode(next(), false),
          right: { type: "identifier", name, unit: true },
        }
      } else if (!curr().newline && consume("lparen")) {
        node = { type: "call", name, args: parseArgs("rparen", `closing parenthesis ) for ${name}(`) }
        if (calls) calls.set(node, { start: t.start, nameEnd: t.start + name.length, end: tokens[idx - 1].start + 1 })
      } else if (
        PAPER_FUNCTIONS.has(name.toLowerCase()) &&
        curr().spaced &&
        ["number", "identifier"].includes(curr().type) &&
        !curr().newline
      ) {
        node = { type: "call", name, args: [binary(3, unary(), true)] }
        if (calls) calls.set(node, { start: t.start, nameEnd: t.start + name.length })
      } else node = { type: "identifier", name }
    } else if (consume("lparen")) {
      node = pipe()
      const closer = expect("rparen", "closing parenthesis )")
      if (node.type === "comparison") node = { type: "unary", op: "+", expr: node }
      if (groups) {
        // Nested groups complete inside-out, so the array is inner-to-outer.
        const pairs = groups.get(node) ?? []
        pairs.push({ open: t.start, close: closer.start })
        groups.set(node, pairs)
      }
    } else if (consume("lbracket")) {
      // `[1, 2; 3, 4]`: semicolons separate matrix rows.
      const rows: AstNode[][] = []
      let row: AstNode[] = []
      if (curr().type !== "rbracket") {
        while (true) {
          row.push(pipe())
          if (consume("comma")) continue
          if (consume("semicolon")) {
            rows.push(row)
            row = []
            if (curr().type === "rbracket") break // trailing `;`
            continue
          }
          break
        }
      }
      expect("rbracket", "closing bracket ]")
      if (rows.length) {
        if (row.length) rows.push(row)
        if (rows.some((r) => r.length !== rows[0].length))
          throw new Error("Every matrix row needs the same number of entries")
        node = { type: "array", elements: rows.map((elements) => ({ type: "array", elements })) }
      } else node = { type: "array", elements: row }
    } else if (consume("lbrace")) {
      const props: { key: string; value: AstNode }[] = []
      if (!match("rbrace"))
        do {
          const k = next()
          if (k.type !== "identifier" && k.type !== "string")
            throw new Error(`Expected a property name but found ${describeToken(k)}`)
          expect("colon", `":" after ${k.value}`)
          props.push({ key: k.value!, value: pipe() })
        } while (consume("comma"))
      expect("rbrace", "closing brace }")
      node = { type: "object", properties: props }
    } else if (t.type === "eof") {
      throw new Error("Incomplete expression — a value is missing at the end")
    } else if (t.type === "rparen") {
      throw new Error("Unexpected ) — there's no matching (")
    } else {
      throw new Error(`Unexpected ${describeToken(t)}`)
    }
    while (true) {
      if (match("dot")) {
        consume("dot")
        const m = next()
        if (!m || m.type !== "identifier") throw new Error('Expected a property name after "."')
        node = { type: "member", object: node, property: m.value! }
      } else if (curr().type === "lbracket") {
        next()
        const index = pipe()
        expect("rbracket", "closing bracket ]")
        node = { type: "index", object: node, index }
      } else if (
        curr().type === "lparen" &&
        (node.type === "member" || node.type === "call" || node.type === "invocation" || node.type === "index")
      ) {
        // (f)(x), obj.method(x) — but `2(3)` is implicit multiplication
        next()
        node = { type: "invocation", callee: node, args: parseArgs("rparen", "closing parenthesis )") }
      } else if (curr().type === "operator" && curr().value === "!") {
        next()
        node = { type: "postfix", op: "!", expr: node }
      } else if (percentAhead()) {
        next()
        node = { type: "postfix", op: "%", expr: node }
        if (tipAhead()) {
          next()
          next()
          node = { type: "binary", op: "*", left: node, right: binary(3, unary(), true) }
        } else if (curr().type === "identifier" && curr().value!.toLowerCase() === "of") {
          next()
          // `20% of 150` — binds like multiplication
          const right = binary(precedence("^")!, unary())
          node = { type: "binary", op: "*", left: node, right }
        }
      } else break
    }
    return node
  }

  // Unary +/- bind looser than ^ so that -2^2 = -(2^2) = -4.
  const unary = (): AstNode => {
    if (curr().type === "operator" && ["+", "-", "!", "not", "√"].includes(curr().value!)) {
      const token = next()
      const raw = token.value!
      const op = raw === "not" ? "!" : raw
      const operand = unary()
      if (op === "√") {
        const node: AstNode = { type: "call", name: "sqrt", args: [binary(precedence("^")!, operand)] }
        if (calls) calls.set(node, { start: token.start, nameEnd: token.start + 1 })
        return node
      }
      return {
        type: "unary",
        op,
        expr: op === "!" ? operand : binary(precedence("^")!, operand),
      }
    }
    return prim()
  }

  /** Operator at the current position (including implicit multiplication). */
  const peekOp = (): { op: string; prec: number; implicit: boolean } | null => {
    const t = curr()
    if (t.type === "operator") {
      const p = precedence(t.value!)
      return p === null ? null : { op: t.value!, prec: p, implicit: false }
    }
    if (t.newline) return null
    // Implicit multiplication: 2x, 2 km, 2(3), (1+2)(3+4), pi rad
    const prev = tokens[idx - 1]
    if (!prev) return null
    if (conversionLength()) return null
    if (t.type === "identifier" && t.value!.toLowerCase() === "of") return null
    const unitAfterNumber =
      t.type === "identifier" &&
      (prev.type === "number" || (prev.type === "operator" && (prev.value === "!" || prev.value === "%"))) &&
      expressionUnit(t.value!, true)
    if (unitAfterNumber) return { op: "*", prec: 3.5, implicit: true }
    const prevOk = prev.type === "number" || prev.type === "rparen" || prev.type === "identifier"
    if (!prevOk) return null
    if (t.type === "identifier" || (t.type === "lparen" && prev.type !== "identifier"))
      return { op: "*", prec: 3, implicit: true }
    return null
  }

  const endsWithUnit = (n: AstNode): boolean =>
    (n.type === "identifier" && !!n.unit) ||
    (n.type === "binary" && (n.op === "*" || n.op === "/") && endsWithUnit(n.right)) ||
    (n.type === "binary" && n.op === "^" && endsWithUnit(n.left))

  /** An integer power right after a unit: `s^2`, `m^-1`. */
  const unitPower = (base: AstNode): AstNode => {
    if (!(curr().type === "operator" && curr().value === "^")) return base
    const neg = peek(1).type === "operator" && peek(1).value === "-"
    const exponent = peek(neg ? 2 : 1)
    if (exponent.type !== "number" || !Number.isInteger(exponent.num)) return base
    const after = peek(neg ? 3 : 2)
    if (["lparen", "dot", "lbracket", "identifier", "number"].includes(after.type) && !after.spaced) return base
    next()
    if (neg) next()
    next()
    const power = numericNode(exponent)
    return { type: "binary", op: "^", left: base, right: neg ? { type: "unary", op: "-", expr: power } : power }
  }
  const unitTail = (unit: AstNode): AstNode => {
    let out = unitPower(unit)
    while (
      curr().type === "operator" &&
      (curr().value === "/" || curr().value === "*") &&
      !curr().spaced &&
      peek(1).type === "identifier" &&
      !peek(1).spaced &&
      expressionUnit(peek(1).value!, true) &&
      !["lparen", "dot", "lbracket"].includes(peek(2).type)
    ) {
      const op = next().value!
      const name = next().value!
      out = { type: "binary", op, left: out, right: unitPower({ type: "identifier", name, unit: true }) }
    }
    return out
  }

  const binary = (lev: number, left: AstNode, implicitOnly = false): AstNode => {
    while (true) {
      const o = peekOp()
      if (
        !o ||
        o.prec < lev ||
        (implicitOnly &&
          ((!o.implicit && o.op !== "^") ||
            (o.implicit && curr().type === "identifier" && PAPER_FUNCTIONS.has(curr().value!.toLowerCase()))))
      )
        break
      if (!o.implicit) next()
      let right = unary()
      if (
        right.type === "identifier" &&
        ((o.implicit &&
          (expressionUnit(right.name, true) ||
            left.type === "number" ||
            left.type === "identifier" ||
            left.type === "call" ||
            endsWithUnit(left))) ||
          ((o.op === "/" || o.op === "*") && endsWithUnit(left) && expressionUnit(right.name, true)))
      ) {
        {
          const pairs = groups?.get(right)
          right = { ...right, unit: true }
          if (pairs) groups?.set(right, pairs)
        }
        // A compound unit belongs to the quantity even across * and /:
        // `9.81 m/s^2` is 9.81 × (m/s²), `5 kg*m/s^2` likewise.
        if (o.implicit && expressionUnit(right.name, true)) right = unitTail(right)
      }
      // ^ is right-associative: 2^3^2 = 2^(3^2)
      while (true) {
        const n = peekOp()
        if (!n) break
        if (n.prec > o.prec) {
          const following = binary(n.prec, right, implicitOnly)
          if (following === right) break
          right = following
        } else if (n.op === "^" && o.op === "^" && !n.implicit) right = binary(n.prec, right, implicitOnly)
        else break
      }
      if ([">", "<", ">=", "<=", "==", "!="].includes(o.op)) {
        if (left.type === "comparison")
          left = { type: "comparison", operands: [...left.operands, right], operators: [...left.operators, o.op] }
        else left = { type: "comparison", operands: [left, right], operators: [o.op] }
      } else left = { type: "binary", op: o.op, left, right }
    }
    return left
  }

  const conversion = (): AstNode => {
    let node = binary(0, unary())
    let len: number
    while ((len = conversionLength())) {
      const keyword = next().value!.toLowerCase()
      const unit = conversionUnitString(tokens, idx, len - 1)
      for (let k = 0; k < len - 1; k++) next()
      node = { type: "convert", expr: node, unit, keyword }
    }
    return node
  }

  const pipe = (): AstNode => {
    let left = conversion()
    while (match("pipe")) {
      next()
      const right = conversion()
      left = { type: "pipe", left, right }
    }
    return left
  }

  const ast = pipe()
  if (curr().type !== "eof") {
    const t = curr()
    if (t.type === "rparen") throw new Error("Unexpected ) — there's no matching (")
    throw new Error(`Unexpected ${describeToken(t)} — check for a missing operator`)
  }
  return ast
}
