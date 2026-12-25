import { tokenize, type Token, type TokenType } from "./tokenizer"

/** Pure syntax parsing. Unit lookup is supplied by the evaluator. */
export { tokenize, type Token } from "./tokenizer"
/** A unit written right after a number: `5 m`, `9.81 m/s^2`. See unit-reading.ts. */
export interface UnitRun {
  names: string[]
  /** The unit as written, e.g. `m/s^2`. */
  text: string
  /** A space separates the number from the unit. */
  spaced: boolean
  /** More factors follow directly, as in `0.5 m v^2`. */
  factor: boolean
  /** The unit just before, as `kg` is in `5 kg m/s^2`. */
  before?: UnitRun
}
export type AstNode =
  | { type: "number"; value: number; literal?: string }
  | { type: "string"; value: string }
  | {
      type: "identifier"
      name: string
      /** written right after a value: prefer unit meaning */
      unit?: boolean
      run?: UnitRun
      /** Source offset, kept for names in a unit run. */
      at?: number
    }
  | {
      type: "binary"
      op: string
      left: AstNode
      right: AstNode
      /** `3 ft 5 in`: two parts of one measurement, written without a sign. */
      mixed?: boolean
    }
  | { type: "comparison"; operands: AstNode[]; operators: string[] }
  | { type: "unary"; op: string; expr: AstNode }
  | { type: "postfix"; op: "!" | "%"; expr: AstNode }
  | { type: "convert"; expr: AstNode; unit: string; keyword: string }
  | {
      type: "call"
      name: string
      args: AstNode[]
      /** `f'(3)`, `f''(x)`: how many primes were written. */
      prime?: number
    }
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

/** Units people write together, largest first. */
const MIXED_MEASURES = [
  ["mi|mile|miles", "yd|yard|yards", "ft|foot|feet", "in|inch|inches"],
  ["km", "m|meter|meters|metre|metres", "cm", "mm"],
  ["lb|lbs|pound|pounds", "oz|ounce|ounces"],
  ["kg", "g|gram|grams"],
  ["week|weeks", "day|days", "h|hr|hrs|hour|hours", "min|mins|minute|minutes", "s|sec|secs|second|seconds"],
].map((ladder) => ladder.map((names) => new Set(names.split("|"))))

function isSmallerPart(larger: string, smaller: string): boolean {
  return MIXED_MEASURES.some((ladder) => {
    const from = ladder.findIndex((names) => names.has(larger))
    return from >= 0 && ladder.findIndex((names) => names.has(smaller)) > from
  })
}

type UnitLookup = (name: string, afterNumber: boolean) => string | null

/**
 * Scan a compound unit expression (`m`, `km/hr`, `m^2`, `kg*m/s^2`, `1/s`,
 * `J/(kg*K)`) starting at `start`. Returns the token count, or 0 when the
 * tokens don't form a complete unit expression.
 */
function scanCompoundUnit(tokens: readonly Token[], start: number, expressionUnit: UnitLookup): number {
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
      // "in" can itself be the target (inches). Keep an unknown first
      // name for the evaluator's "Unknown unit" message, but stop before
      // a variable in e.g. "length in cm * count".
      const name = t.value!
      if (i !== start && !expressionUnit(name, true)) return false
      if (name !== "in" && CONVERSION_WORDS.has(name.toLowerCase())) return false
      i++
    } else if (i === start && t.type === "number" && t.num === 1) {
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
export function conversionTokenCount(tokens: readonly Token[], index: number, expressionUnit: UnitLookup): number {
  const keyword = tokens[index]
  if (keyword?.type !== "identifier" || !CONVERSION_WORDS.has(keyword.value!.toLowerCase())) return 0
  const count = scanCompoundUnit(tokens, index + 1, expressionUnit)
  if (!count) return 0
  const after = tokens[index + 1 + count]
  if (!after || TERMINATORS.has(after.type) || after.type === "operator") return 1 + count
  // A subsequent identifier can start another conversion or an implicit
  // product ("1 m in cm x"). In "5 in in cm" the first "in" is a unit.
  if (after.type !== "identifier") return 0
  if (tokens[index - 1]?.type === "number" && tokens[index + 1].value === "in") return 0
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
  expressionUnit: UnitLookup,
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

  let bars = 0
  /** Consume one bar, splitting the `||` token when bars touch: `||x| - 1|`. */
  const openBar = () => {
    const token = next()
    if (token.type === "pipe") return
    const single = (start: number): Token => ({ type: "pipe", value: "|", start })
    tokens.splice(idx - 1, 1, single(token.start), single(token.start + 1))
  }

  /**
   * `2|x|`: a bar right after a value opens an absolute value when its partner
   * ends the term. A pipeline never ends in a bar, so `x|f|g` is unaffected.
   */
  const barFactor = () => {
    if (bars || curr().type !== "pipe" || curr().spaced) return false
    let depth = 0
    for (let k = 1; ; k++) {
      const t = peek(k)
      if (t.type === "eof") return false
      if (["lparen", "lbracket", "lbrace"].includes(t.type)) depth++
      else if (["rparen", "rbracket", "rbrace"].includes(t.type)) {
        if (--depth < 0) return false
      } else if (t.type === "pipe" && !depth) {
        const after = peek(k + 1)
        return (
          (after.type === "operator" && !["!", "not", "√"].includes(after.value!)) ||
          ["eof", "rparen", "rbracket", "rbrace", "comma", "semicolon"].includes(after.type)
        )
      }
    }
  }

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
      } else if (curr().type === "prime") {
        const prime = next().num!
        const nameEnd = curr().start
        expect("lparen", "opening parenthesis (")
        const args = parseArgs("rparen", "closing parenthesis )")
        if (args.length !== 1) throw new Error(`${name}' needs one value — write it like ${name}'(3)`)
        node = { type: "call", name: "deriv", args: [{ type: "identifier", name }, args[0]], prime }
        if (calls) calls.set(node, { start: t.start, nameEnd, end: tokens[idx - 1].start + 1 })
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
    } else if (t.type === "pipe" || (t.type === "operator" && t.value === "||")) {
      // |x| — bars where a value is expected are an absolute value, not a pipe.
      openBar()
      bars++
      const inside = binary(0, unary())
      if (curr().value === "||") openBar()
      else expect("pipe", "closing bar |")
      bars--
      node = { type: "call", name: "abs", args: [inside] }
      if (calls) calls.set(node, { start: t.start, nameEnd: t.start + 1, end: tokens[idx - 1].start + 1 })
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
  const peekOp = (): { op: string; prec: number; implicit: boolean; conversion?: number } | null => {
    const t = curr()
    if (t.type === "operator") {
      if (bars > 1 && t.value === "||") return null
      const p = precedence(t.value!)
      return p === null ? null : { op: t.value!, prec: p, implicit: false }
    }
    if (t.newline) return null
    // Implicit multiplication: 2x, 2 km, 2(3), (1+2)(3+4), pi rad
    const prev = tokens[idx - 1]
    if (!prev) return null
    // Conversion applies to the arithmetic on its left, before comparison.
    // As a postfix operator it can be followed by ordinary arithmetic.
    const conversion = conversionTokenCount(tokens, idx, expressionUnit)
    if (conversion) return { op: t.value!.toLowerCase(), prec: 1, implicit: false, conversion }
    if (t.type === "identifier" && t.value!.toLowerCase() === "of") return null
    const unitAfterNumber =
      t.type === "identifier" &&
      (prev.type === "number" || (prev.type === "operator" && (prev.value === "!" || prev.value === "%"))) &&
      expressionUnit(t.value!, true)
    // `1/2 cup` is half a cup: a tight numeric fraction is read before its unit.
    const fraction =
      t.spaced &&
      prev.type === "number" &&
      !prev.spaced &&
      tokens[idx - 2]?.value === "/" &&
      !tokens[idx - 2].spaced &&
      tokens[idx - 3]?.type === "number"
    if (unitAfterNumber) return { op: "*", prec: fraction ? 3 : 3.5, implicit: true }
    if (prev.type !== "operator" && prev.type !== "comma" && barFactor()) return { op: "*", prec: 3, implicit: true }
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
  const lastRun = (node: AstNode): UnitRun | undefined => {
    if (node.type === "identifier") return node.run
    if (node.type !== "binary") return
    return lastRun(node.op === "^" ? node.left : node.right)
  }
  const unitTail = (
    unit: AstNodeOf<"identifier">,
    start: Token | undefined,
    afterNumber: boolean,
    before?: UnitRun,
  ): AstNode => {
    const from = idx - 1
    const run: UnitRun = { names: [unit.name], text: unit.name, spaced: !!start?.spaced && afterNumber, factor: false }
    if (before) run.before = before
    let out = unitPower({ ...unit, run, at: start?.start })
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
      const at = curr().start
      const name = next().value!
      run.names.push(name)
      out = { type: "binary", op, left: out, right: unitPower({ type: "identifier", name, unit: true, run, at }) }
    }
    run.text = conversionUnitString(tokens, from, idx - from)
    const after = curr()
    const attached = after.type === "operator" && (after.value === "*" || after.value === "/") && !after.spaced
    const factor = attached ? peek(1) : after
    run.factor =
      !after.newline &&
      (factor.type === "lparen" ||
        (factor.type === "identifier" && !(factor === after && CONVERSION_WORDS.has(factor.value!.toLowerCase()))))
    return out
  }

  /** `3 ft 5 in`, `1 hr 30 min`: smaller parts of the same measurement add up. */
  const mixedMeasure = (whole: AstNode, unit: string): AstNode => {
    let out = whole
    let larger = unit
    const amount = whole.type === "binary" ? whole.left : whole
    const op = amount.type === "unary" && amount.op === "-" ? "-" : "+"
    while (curr().type === "number" && curr().spaced && !curr().newline && peek(1).type === "identifier") {
      const smaller = peek(1).value!
      if (!isSmallerPart(larger, smaller) || conversionTokenCount(tokens, idx + 1, expressionUnit)) break
      const after = peek(2)
      if (after.value === "^" || ((after.value === "/" || after.value === "*") && !after.spaced)) break
      const number = numericNode(next())
      const name = next()
      const run: UnitRun = { names: [smaller], text: smaller, spaced: !!name.spaced, factor: false }
      const part: AstNode = { type: "identifier", name: smaller, unit: true, run, at: name.start }
      out = {
        type: "binary",
        op,
        left: out,
        right: { type: "binary", op: "*", left: number, right: part },
        mixed: true,
      }
      larger = smaller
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
      if (o.conversion) {
        const unit = conversionUnitString(tokens, idx + 1, o.conversion - 1)
        idx += o.conversion
        left = { type: "convert", expr: left, unit, keyword: o.op }
        continue
      }
      const afterNumber = o.implicit && tokens[idx - 1].type === "number"
      if (!o.implicit) next()
      const head = curr()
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
        if (o.implicit && right.type === "identifier" && expressionUnit(right.name, true))
          right = unitTail(right, head as Token, afterNumber, afterNumber ? undefined : lastRun(left))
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
      if (afterNumber && right.type === "identifier" && right.run) left = mixedMeasure(left, right.name)
    }
    return left
  }

  const pipe = (): AstNode => {
    let left = binary(0, unary())
    while (match("pipe")) {
      next()
      const right = binary(0, unary())
      left = { type: "pipe", left, right }
    }
    return left
  }

  const ast = pipe()
  if (curr().type !== "eof") {
    const t = curr()
    if (t.type === "rparen") throw new Error("Unexpected ) — there's no matching (")
    const before = tokens[idx - 1]
    if (t.type === "comma" && before?.type === "number" && peek(1).type === "number" && !peek(1).spaced)
      throw new Error(`Write ${before.value}${peek(1).value} without the comma — commas separate values in a list`)
    if (t.type === "number" && before?.value?.toLowerCase() === "x" && tokens[idx - 2]?.type === "number")
      throw new Error(`Use * to multiply — like ${tokens[idx - 2].value} * ${t.value}`)
    throw new Error(`Unexpected ${describeToken(t)} — check for a missing operator`)
  }
  return ast
}
