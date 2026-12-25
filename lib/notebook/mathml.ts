/**
 * Typeset a notebook line as MathML: `(a + b) / (2 * g)` becomes a stacked
 * fraction, `sqrt(x^2 + 1)` a radical, `v0` a subscript, `theta` θ.
 *
 * Built from the engine's own parse tree, so what you see is what was
 * computed. Numbers come from the source text (12.50 stays 12.50, 3,5 stays
 * 3,5) and remember where they are, so they stay draggable when typeset.
 * Anything it can't render faithfully returns null — the line stays as typed.
 */
import {
  isArrayNode,
  parseEquation,
  parseExpression,
  type AstNode,
  type SourceCalls,
  type SourceGroups,
  type SourceNumbers,
} from "../math/parse"
import { indexedSeriesVariable } from "../math/parser"
import { isUnitName } from "../math/units"
import { drawnAsUnit } from "../math/unit-reading"
import { hueStyle } from "./symbol-hue"
import { trailingComment } from "./symbol-notes"
import { codeMask } from "../math/source"
import { answerArrowIndex } from "./lines"
import { GREEK } from "./greek"
import { delocalize, type DecimalMark } from "./locale"

export interface TypesetNumber {
  /** Offset of the number in the line's text. */
  start: number
  text: string
}

export interface TypesetLine {
  /** MathML for the part before `=>` (children of a <math> element). */
  mathml: string
  /** Characters of the line the typeset version replaces (the input part). */
  replaces: number
  /** Draggable numbers, in order; `data-np-k` in the MathML indexes this. */
  numbers: TypesetNumber[]
}

export type FractionLayout = "stacked" | "compact" | "inline"

export interface TypesetContext {
  decimal: DecimalMark
  /** Names the notebook defines as values (they shadow unit names). */
  variables: Set<string>
  /** Custom functions defined in the notebook. */
  functions?: Set<string>
  /** Annotate defined variables/functions and source character spans for click-to-edit. */
  styleSymbols?: boolean
  fractionLayout?: FractionLayout
}

type Span = [number, number]

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const CONSTANTS: Record<string, string> = { pi: "π", tau: "τ", phi: "φ", inf: "∞", infinity: "∞" }
const OPS: Record<string, string> = {
  "+": "+",
  "-": "−",
  "=": "=",
  "==": "=",
  "!=": "≠",
  ">=": "≥",
  "<=": "≤",
  ">": "&gt;",
  "<": "&lt;",
  mod: "mod",
  "%": "mod",
}

// Precedence for deciding where brackets are needed.
const P = { cmp: 1, add: 2, mul: 3, neg: 4, pow: 5, frac: 6, atom: 7 }

class Unsupported extends Error {}

interface Out {
  ml: string
  prec: number
}

const spanAttr = (ctx: TypesetContext, span?: Span | null) =>
  ctx.styleSymbols && span ? ` data-np-src="${span[0]}:${span[1]}"` : ""

const mrow = (ml: string) => `<mrow>${ml}</mrow>`
/** Binary operators and relations get the breathing room typeset math has. */
const bin = (sym: string, extra = "") => `<mo lspace="0.22em" rspace="0.22em"${extra}>${sym}</mo>`
const rel = (sym: string, extra = "") => `<mo lspace="0.3em" rspace="0.3em"${extra}>${sym}</mo>`

/*
 * Operators are spaced like typeset math, never like the keystrokes: `w*h`
 * and `w * h` read the same. The caret's line is drawn as notation too, so
 * nothing needs the typed spaces to stay put while editing.
 */
function sourceSpacedOp(
  fallback: string,
  _sym: string,
  _extra: string,
  _line: string | undefined,
  _span: Span | null | undefined,
): string {
  return fallback
}
/** Function-call brackets stay text-sized; grouping brackets may stretch. */
const open = (attrs = "") => `<mo stretchy="false"${attrs}>(</mo>`
const close = (attrs = "") => `<mo stretchy="false"${attrs}>)</mo>`
const paren = (o: Out, min: number) => (o.prec < min ? `<mo>(</mo>${o.ml}<mo>)</mo>` : o.ml)

function symbolClass(name: string, ctx: TypesetContext, role?: "var" | "fn" | "call"): string {
  if (!ctx.styleSymbols) return ""
  // A built-in call head (mean, solve, sqrt…): its own colour, like a library call in a code theme.
  if (role === "call") return "np-call"
  if (role === "fn" || ctx.functions?.has(name) || ctx.functions?.has(name.toLowerCase())) return "np-fn"
  if (role === "var" || ctx.variables.has(name)) return "np-var"
  return ""
}

function nameML(
  name: string,
  ctx: TypesetContext,
  asUnit = false,
  role?: "var" | "fn" | "call",
  span?: Span | null,
  nested = false,
  def = false,
): string {
  const src = spanAttr(ctx, span)
  if (asUnit) return `<mi mathvariant="normal" class="np-tunit"${src}>${esc(name)}</mi>`
  // The name being defined (left of `=`) takes the one definition accent;
  // every other occurrence stays in plain ink, as in a calm editor theme.
  const kind = symbolClass(name, ctx, role)
  const cls = kind && def ? `${kind} np-def` : kind
  // Dependency tracing finds symbols by name; a subscript's base is not the symbol itself.
  // Built-ins are not symbols of the notebook, so dependency tracing skips them.
  const traced = cls && cls !== "np-call" && !nested
  const attr =
    (cls ? ` class="${cls}"${traced ? ` data-np-name="${esc(name)}" style="${hueStyle(name)}"` : ""}` : "") + src
  const greek = Object.hasOwn(GREEK, name) ? GREEK[name] : Object.hasOwn(CONSTANTS, name) ? CONSTANTS[name] : undefined
  if (greek) return `<mi${attr}>${greek}</mi>`
  // v0, x_1, theta_2 → subscripts. Base and subscript carry their own precise
  // spans when the token's span is known, so structured editing can place the
  // caret inside either part; the msub keeps the whole-symbol span/class.
  const sub = name.match(/^([a-zA-Z]+?)_?(\d+|[a-zA-Z])$/)
  if (sub && name.includes("_")) {
    const baseSpan = span ? ([span[0], span[0] + sub[1].length] as Span) : null
    const subSpan = span ? ([span[1] - sub[2].length, span[1]] as Span) : null
    return `<msub${attr}>${nameML(sub[1], ctx, false, role, baseSpan, true)}<mi${spanAttr(ctx, subSpan)}>${esc(sub[2])}</mi></msub>`
  }
  const digits = name.match(/^([a-zA-Z]+)(\d+)$/)
  if (digits) {
    const baseSpan = span ? ([span[0], span[0] + digits[1].length] as Span) : null
    const subSpan = span ? ([span[1] - digits[2].length, span[1]] as Span) : null
    return `<msub${attr}>${nameML(digits[1], ctx, false, role, baseSpan, true)}<mn${spanAttr(ctx, subSpan)}>${digits[2]}</mn></msub>`
  }
  return `<mi${attr}>${esc(name)}</mi>`
}

/** Monotonic left-to-right scanner that maps emitted tokens back to source character spans. */
class SourceCursor {
  pos = 0
  private masked: string
  constructor(
    private raw: string,
    private base: number,
  ) {
    this.masked = codeMask(raw)
  }

  advanceTo(lineOffset: number) {
    const relOffset = lineOffset - this.base
    if (relOffset > this.pos) this.pos = relOffset
  }

  nextIdent(name: string): Span | null {
    // `theta` may be written as its glyph: either spelling is the token.
    const glyph = Object.hasOwn(GREEK, name) ? GREEK[name] : ""
    const re = new RegExp(`\\b${escRe(name)}\\b${glyph ? `|${glyph}` : ""}`, "g")
    re.lastIndex = this.pos
    const m = re.exec(this.masked)
    if (!m) return null
    this.pos = m.index + m[0].length
    return [this.base + m.index, this.base + this.pos]
  }

  nextOp(op: string): Span | null {
    const rest = this.masked.slice(this.pos)
    const m = rest.match(/^[\s)\],;]*/)
    const start = this.pos + (m?.[0].length ?? 0)
    // ÷ is the same operator as / to the parser (× and · as *) — accept any spelling.
    for (const spelling of op === "/" ? ["/", "÷"] : op === "*" ? ["*", "×", "·"] : [op]) {
      if (this.masked.startsWith(spelling, start)) {
        this.pos = start + spelling.length
        return [this.base + start, this.base + this.pos]
      }
    }
    return null
  }

  nextString(): Span | null {
    const slice = this.raw.slice(this.pos)
    const m = slice.match(/["'](?:\\.|[^"'\\])*["']/)
    if (!m || m.index === undefined) return null
    const start = this.pos + m.index
    this.pos = start + m[0].length
    return [this.base + start, this.base + this.pos]
  }
}

function shortFractionOperand(node: AstNode): boolean {
  if (node.type === "number") return (node.literal ?? String(node.value)).length <= 6
  return node.type === "identifier" && node.name.length <= 8
}

class Emitter {
  constructor(
    private ctx: TypesetContext,
    /** Draggable numbers collected while emitting, in emission order. */
    private numbers: TypesetNumber[],
    private cursor?: SourceCursor,
    /** The whole source line, when spans refer to it (editor typesetting). */
    private line?: string,
    /** Typed grouping parentheses, in expression offsets — rendered as real fences. */
    private groups?: SourceGroups,
    /** Translate group offsets to line offsets exactly once. */
    private groupOffset = 0,
    /** Written call ranges (name through closing parenthesis), expression offsets. */
    private calls?: SourceCalls,
    /** Exact source span of each real numeric literal, by AST node. */
    private spans?: SourceNumbers,
  ) {}

  private op(kind: "bin" | "rel", sym: string, span: Span | null | undefined): string {
    const extra = spanAttr(this.ctx, span)
    return sourceSpacedOp(kind === "bin" ? bin(sym, extra) : rel(sym, extra), sym, extra, this.line, span)
  }

  number(node: Extract<AstNode, { type: "number" }>): Out {
    const span = this.spans?.get(node)
    if (span && this.line) {
      const start = this.groupOffset + span.start
      const end = this.groupOffset + span.end
      const text = this.line.slice(start, end)
      const k = this.numbers.push({ start, text }) - 1
      this.cursor?.advanceTo(end)
      return { ml: `<mn data-np-k="${k}">${esc(text)}</mn>`, prec: P.atom }
    }
    // Synthesized digits (x², unit powers) have no source to drag to.
    return { ml: `<mn>${esc(String(node.value))}</mn>`, prec: P.atom }
  }

  isUnit(node: AstNode) {
    return (
      node.type === "identifier" &&
      isUnitName(node.name) &&
      (!this.ctx.variables.has(node.name) || drawnAsUnit(node, this.ctx.variables))
    )
  }

  /** `m`, `m/s`, `s^2`, `kg*m/s^2` — a unit and nothing else. */
  isUnitExpr(node: AstNode): boolean {
    if (node.type === "identifier") return this.isUnit(node) || (!!node.unit && !this.ctx.variables.has(node.name))
    if (node.type === "binary") {
      if (node.op === "^")
        return (
          this.isUnitExpr(node.left) &&
          (node.right.type === "number" || (node.right.type === "unary" && node.right.expr.type === "number"))
        )
      if (node.op === "*" || node.op === "/") return this.isUnitExpr(node.left) && this.isUnitExpr(node.right)
    }
    return false
  }

  /** `9.81 m`, `2 × 3 kg`: a quantity whose last factor is a unit. */
  endsWithUnit(node: AstNode): boolean {
    return node.type === "binary" && node.op === "*" && this.isUnitExpr(node.right)
  }

  /**
   * Public entry: wraps the node in its typed grouping parentheses, if any.
   * The fences are real source-mapped glyphs (click targets, caret anchors),
   * inner-to-outer for nested groups, and the result is atomic so precedence
   * logic never adds a second pair around them.
   */
  emit(node: AstNode, inlineDivision = false, quietOuter = false): Out {
    const rawPairs = this.groups?.get(node)
    if (!rawPairs?.length) return this.emitNode(node, inlineDivision)
    // Parser completion order is the invariant: inner-to-outer.
    this.cursor?.advanceTo(this.groupOffset + rawPairs[0].open + 1)
    let ml = this.emitNode(node, inlineDivision).ml
    rawPairs.forEach((pair, i) => {
      const openAt = pair.open + this.groupOffset
      const closeAt = pair.close + this.groupOffset
      // A typed group that is a whole numerator or denominator: the fraction
      // bar already groups it, so its brackets stay in the source (and keep
      // their caret anchors) but are not drawn.
      const quiet = quietOuter && i === rawPairs.length - 1 ? ` class="np-quiet-fence"` : ""
      ml = `<mrow class="np-group"><mo fence="true" form="prefix" symmetric="false"${quiet}${spanAttr(this.ctx, [openAt, openAt + 1])}>(</mo>${ml}<mo fence="true" form="postfix" symmetric="false"${quiet}${spanAttr(this.ctx, [closeAt, closeAt + 1])}>)</mo></mrow>`
    })
    this.cursor?.advanceTo(this.groupOffset + rawPairs[rawPairs.length - 1].close + 1)
    return { ml, prec: P.atom }
  }

  private emitNode(node: AstNode, inlineDivision: boolean): Out {
    switch (node.type) {
      case "number":
        return this.number(node)
      case "identifier": {
        const span = this.cursor?.nextIdent(node.name)
        return { ml: nameML(node.name, this.ctx, this.isUnit(node), undefined, span), prec: P.atom }
      }
      case "string": {
        const span = this.cursor?.nextString()
        return { ml: `<mtext${spanAttr(this.ctx, span)}>“${esc(node.value)}”</mtext>`, prec: P.atom }
      }
      case "unary": {
        const opSpan = this.cursor?.nextOp(node.op)
        const inner = this.emit(node.expr)
        if (node.op === "-")
          return {
            ml: `<mo lspace="0" rspace="0.05em"${spanAttr(this.ctx, opSpan)}>−</mo>${paren(inner, P.neg)}`,
            prec: P.neg,
          }
        if (node.op === "+") return inner
        if (node.op === "!") return { ml: `<mo${spanAttr(this.ctx, opSpan)}>¬</mo>${paren(inner, P.neg)}`, prec: P.neg }
        throw new Unsupported()
      }
      case "postfix": {
        const inner = this.emit(node.expr)
        const opSpan = this.cursor?.nextOp(node.op)
        return { ml: `${paren(inner, P.atom)}<mo${spanAttr(this.ctx, opSpan)}>${node.op}</mo>`, prec: P.frac }
      }
      case "comparison": {
        const operators: Record<string, string> = { ">": ">", "<": "&lt;", ">=": "≥", "<=": "≤", "==": "=", "!=": "≠" }
        const parts: string[] = []
        node.operands.forEach((operand, i) => {
          if (i) {
            const rawOp = node.operators[i - 1]
            const opSpan = this.cursor?.nextOp(rawOp)
            parts.push(this.op("rel", operators[rawOp], opSpan))
          }
          parts.push(this.emit(operand).ml)
        })
        return { ml: parts.join(""), prec: P.cmp }
      }
      case "binary":
        return this.binary(node, inlineDivision)
      case "convert": {
        const inner = this.emit(node.expr)
        const kwSpan = this.cursor?.nextIdent(node.keyword)
        const unitSpan = this.cursor?.nextIdent(node.unit)
        return {
          ml: `${paren(inner, P.add)}<mtext class="np-tkw"${spanAttr(this.ctx, kwSpan)}>&#x2004;${esc(node.keyword)}&#x2004;</mtext>${nameML(node.unit, this.ctx, true, undefined, unitSpan)}`,
          prec: P.cmp,
        }
      }
      case "call":
        return this.call(node)
      case "array": {
        const rows = node.elements
        if (
          rows.length > 0 &&
          rows.every(isArrayNode) &&
          rows.every((r) => r.elements.length === rows[0].elements.length)
        ) {
          const table = rows
            .map((r) => `<mtr>${r.elements.map((c) => `<mtd>${this.emit(c).ml}</mtd>`).join("")}</mtr>`)
            .join("")
          return {
            ml: `<mrow><mo fence="true" stretchy="true">[</mo><mtable class="np-matrix">${table}</mtable><mo fence="true" stretchy="true">]</mo></mrow>`,
            prec: P.atom,
          }
        }
        const sep = this.ctx.decimal === "," ? ";" : ","
        return {
          ml: `<mo>[</mo>${rows.map((e) => this.emit(e).ml).join(`<mo separator="true">${sep}</mo>`)}<mo>]</mo>`,
          prec: P.atom,
        }
      }
      default:
        throw new Unsupported()
    }
  }

  binary(node: Extract<AstNode, { type: "binary" }>, inlineDivision = false): Out {
    const { op } = node
    if (node.mixed) {
      const whole = this.emit(node.left)
      const part = this.emit(node.right)
      return { ml: `${whole.ml}<mspace width="0.3em"/>${part.ml}`, prec: P.mul }
    }
    if (op === "/") {
      // A unit rate stays on the line: 9.81 m/s², never a stacked fraction.
      if (this.isUnitExpr(node.right) && (this.isUnitExpr(node.left) || this.endsWithUnit(node.left))) {
        const left = this.emit(node.left)
        const opSpan = this.cursor?.nextOp("/")
        const right = this.emit(node.right)
        return {
          ml: `${paren(left, P.mul)}<mo lspace="0" rspace="0"${spanAttr(this.ctx, opSpan)}>/</mo>${paren(right, P.pow)}`,
          prec: P.mul,
        }
      }
      const slash =
        this.ctx.fractionLayout === "inline" ||
        (this.ctx.fractionLayout === "compact" && shortFractionOperand(node.left) && shortFractionOperand(node.right))
      const quiet = !inlineDivision && !slash
      const left = this.emit(node.left, true, quiet)
      const opSpan = this.cursor?.nextOp("/")
      const right = this.emit(node.right, true, quiet)
      if (slash) {
        const operator = `<mo lspace="0.42em" rspace="0.42em"${spanAttr(this.ctx, opSpan)}>/</mo>`
        return {
          ml: `<mrow class="np-inline-division">${paren(left, P.mul)}${operator}${paren(right, P.mul + 1)}</mrow>`,
          prec: P.mul,
        }
      }
      // A division directly inside another division stays inline: one bar is
      // one bar — `14.50/55/2` reads `14.50 ÷ 55` over `2`, never a double stack.
      if (inlineDivision) {
        // The inline ÷ always gets its deliberate air, even typed tight — a
        // squeezed `14.50÷55` numerator would read as one long number.
        return {
          ml: `${paren(left, P.mul)}${bin("÷", spanAttr(this.ctx, opSpan))}${paren(right, P.mul + 1)}`,
          prec: P.mul,
        }
      }
      return { ml: `<mfrac${spanAttr(this.ctx, opSpan)}>${mrow(left.ml)}${mrow(right.ml)}</mfrac>`, prec: P.frac }
    }
    if (op === "^") {
      const base = this.emit(node.left)
      const opSpan = this.cursor?.nextOp("^")
      // A whole exponent's brackets are grouping only: the raised position
      // already shows it — x^(n+1) draws as x with n+1 above.
      const exp = this.emit(node.right, false, true)
      return {
        ml: `<msup${spanAttr(this.ctx, opSpan)}>${mrow(paren(base, P.atom))}${mrow(exp.ml)}</msup>`,
        prec: P.pow,
      }
    }
    if (op === "*") {
      // $12.50: a currency sign written first is drawn first.
      if (
        node.left.type === "number" &&
        node.left.literal === undefined &&
        node.right.type === "identifier" &&
        "$€£".includes(node.right.name)
      ) {
        const amount = this.emit(node.left)
        return {
          ml: `<mi mathvariant="normal" class="np-tunit">${esc(node.right.name)}</mi>${amount.ml}`,
          prec: P.atom,
        }
      }
      const left = this.emit(node.left)
      const isUnit = this.isUnit(node.right) || (this.isUnitExpr(node.right) && node.right.type !== "identifier")
      const implicit =
        node.left.type === "number" &&
        ((node.right.type === "identifier" && node.right.unit) || node.right.type === "call")
      const opSpan = !isUnit && !implicit ? this.cursor?.nextOp("*") : null
      const right = this.emit(node.right)
      // 5 km: a quantity — thin space, upright unit
      if (isUnit) return { ml: `${paren(left, P.mul)}<mspace width="0.2em"/>${right.ml}`, prec: P.mul }
      // 2x, 3(a + b): implicit multiplication, as written
      if (implicit) return { ml: `${left.ml}<mo>&#x2062;</mo>${paren(right, P.pow)}`, prec: P.mul }
      // `2 v sin(θ)`: no × was typed, so none is drawn — a thin space keeps
      // a function name apart from what it multiplies.
      if (this.cursor && !opSpan && node.right.type !== "number") {
        // `is this`: two whole words side by side would read as one.
        const words = [node.left, node.right].every((n) => n.type === "identifier" && n.name.length > 1)
        const gap = words
          ? `<mspace width="0.28em"/>`
          : node.right.type === "call" || node.left.type === "call"
            ? `<mspace width="0.17em"/>`
            : ""
        return { ml: `${paren(left, P.mul)}<mo>&#x2062;</mo>${gap}${paren(right, P.pow)}`, prec: P.mul }
      }
      return { ml: `${paren(left, P.mul)}${this.op("bin", "×", opSpan)}${paren(right, P.neg)}`, prec: P.mul }
    }
    const symbol = OPS[op]
    if (!symbol) throw new Unsupported()
    const prec = op === "+" || op === "-" ? P.add : op === "mod" || op === "%" ? P.mul : P.cmp
    const left = this.emit(node.left)
    const opSpan = op === "mod" ? this.cursor?.nextIdent("mod") : this.cursor?.nextOp(op)
    const right = this.emit(node.right)
    // `mod` is a word: keep MathML's spacing for it.
    const mo =
      op === "mod"
        ? prec === P.cmp
          ? rel(symbol, spanAttr(this.ctx, opSpan))
          : bin(symbol, spanAttr(this.ctx, opSpan))
        : this.op(prec === P.cmp ? "rel" : "bin", symbol, opSpan)
    return { ml: `${paren(left, prec)}${mo}${paren(right, prec + 1)}`, prec }
  }

  /**
   * The written parentheses of an ordinary call carry their exact spans, so
   * the caret can enter and leave the argument list without dropping the
   * projection. Verified against the real characters — nothing synthesized.
   */
  private callFences(range?: { nameEnd: number; end?: number }) {
    let openAttr = ""
    let closeAttr = ""
    if (range?.end !== undefined && this.line) {
      const openAt = this.line.indexOf("(", this.groupOffset + range.nameEnd)
      const closeAt = this.groupOffset + range.end - 1
      if (openAt >= 0 && openAt < closeAt && this.line[openAt] === "(")
        openAttr = spanAttr(this.ctx, [openAt, openAt + 1])
      if (this.line[closeAt] === ")") closeAttr = spanAttr(this.ctx, [closeAt, closeAt + 1])
    }
    return { openAttr, closeAttr }
  }

  call(node: Extract<AstNode, { type: "call" }>): Out {
    const { name, args } = node
    const lower = name.toLowerCase()
    // The written call range when the parser recorded one. Only a complete
    // call (through its closing parenthesis) is the selectable structure;
    // shorthand `sqrt x` and Unicode `√x` contribute just their name span —
    // never a whole that would swallow neighbouring source.
    const range = this.calls?.get(node)
    const whole: Span | undefined =
      range?.end !== undefined ? [this.groupOffset + range.start, this.groupOffset + range.end] : undefined
    let nameSpan: Span | null | undefined
    if (range) {
      nameSpan = [this.groupOffset + range.start, this.groupOffset + range.nameEnd]
      this.cursor?.advanceTo(this.groupOffset + range.nameEnd)
    } else {
      nameSpan = this.cursor?.nextIdent(name)
    }
    const a = (i: number) => this.emit(args[i])
    if (node.prime && args[0].type === "identifier") {
      const fn = args[0].name
      const role = this.ctx.functions?.has(fn) || this.ctx.functions?.has(fn.toLowerCase()) ? "fn" : "call"
      const { openAttr, closeAttr } = this.callFences(range)
      return {
        ml: `${mrow(nameML(fn, this.ctx, false, role, nameSpan))}<mspace width="0.06em"/><mo class="np-prime" lspace="0" rspace="0">${"′".repeat(node.prime)}</mo><mo>&#x2061;</mo>${open(openAttr)}${a(1).ml}${close(closeAttr)}`,
        prec: P.atom,
      }
    }
    // Custom user functions never take the specialized structure shapes.
    const custom = this.ctx.functions?.has(name) || this.ctx.functions?.has(lower)
    if (!custom) {
      if (lower === "sqrt" && args.length === 1)
        return { ml: `<msqrt${spanAttr(this.ctx, whole)}><mrow>${a(0).ml}</mrow></msqrt>`, prec: P.atom }
      if (lower === "cbrt" && args.length === 1)
        return { ml: `<mroot${spanAttr(this.ctx, whole)}>${mrow(a(0).ml)}<mn>3</mn></mroot>`, prec: P.atom }
      if (lower === "nthroot" && args.length === 2)
        return { ml: `<mroot${spanAttr(this.ctx, whole)}>${mrow(a(0).ml)}${mrow(a(1).ml)}</mroot>`, prec: P.atom }
    }
    // Paired delimiters as real fences: grouped, a little air inside, and no
    // stretching to the height of a neighbouring fraction.
    const fence = (open: string, close: string, inner: string) =>
      `<mrow><mo${spanAttr(this.ctx, nameSpan)} fence="true" form="prefix" stretchy="false" lspace="0.12em" rspace="0.14em">${open}</mo>${inner}<mo fence="true" form="postfix" stretchy="false" lspace="0.14em" rspace="0.12em">${close}</mo></mrow>`
    if (lower === "abs" && args.length === 1) return { ml: fence("|", "|", a(0).ml), prec: P.atom }
    if (lower === "norm" && args.length === 1) return { ml: fence("‖", "‖", a(0).ml), prec: P.atom }
    if (lower === "norm" && args.length === 2)
      return { ml: `<msub>${fence("‖", "‖", a(0).ml)}<mrow>${a(1).ml}</mrow></msub>`, prec: P.atom }
    if (lower === "floor" && args.length === 1) return { ml: fence("⌊", "⌋", a(0).ml), prec: P.atom }
    if (lower === "ceil" && args.length === 1) return { ml: fence("⌈", "⌉", a(0).ml), prec: P.atom }
    // sum(expr, i, a, b) / prod(expr, i, a, b): emit in source order so data-np-k stays aligned.
    // A defined second-argument variable only reads as sigma/pi when the body
    // mentions it — exactly the evaluator's own ambiguity rule.
    if (!custom && indexedSeriesVariable(lower, args, (name) => this.ctx.variables.has(name))) {
      const e = a(0),
        v = a(1),
        lo = a(2),
        hi = a(3)
      const sym = lower === "sum" ? "∑" : "∏"
      return {
        ml: `<mrow class="np-series"${spanAttr(this.ctx, whole)}><munderover><mo largeop="true">${sym}</mo><mrow>${v.ml}<mo>=</mo><mrow>${lo.ml}</mrow></mrow><mrow>${hi.ml}</mrow></munderover><mrow>${paren(e, P.mul + 1)}</mrow></mrow>`,
        prec: P.add,
      }
    }
    if (lower === "integrate") {
      if (args.length === 4 && args[1].type === "identifier") {
        const e = a(0),
          v = a(1),
          lo = a(2),
          hi = a(3)
        return {
          ml: `<msubsup><mo largeop="true">∫</mo><mrow>${lo.ml}</mrow><mrow>${hi.ml}</mrow></msubsup><mrow>${e.ml}</mrow><mspace width="0.18em"/><mi>d</mi>${v.ml}`,
          prec: P.mul,
        }
      }
      if (args.length === 3) {
        const f = a(0),
          lo = a(1),
          hi = a(2)
        // integrate(f, 0, 3): the function by name is f(x) under the sign.
        const body =
          args[0].type === "identifier" && !this.ctx.variables.has(args[0].name)
            ? `${f.ml}<mo>&#x2061;</mo><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo>`
            : f.ml
        return {
          ml: `<msubsup><mo largeop="true">∫</mo><mrow>${lo.ml}</mrow><mrow>${hi.ml}</mrow></msubsup><mrow>${body}</mrow><mspace width="0.18em"/><mi>d</mi><mi>x</mi>`,
          prec: P.mul,
        }
      }
      if (args.length === 2 && args[1].type === "identifier") {
        const e = a(0),
          v = a(1)
        return {
          ml: `<mo largeop="true">∫</mo><mrow>${e.ml}</mrow><mspace width="0.18em"/><mi>d</mi>${v.ml}`,
          prec: P.mul,
        }
      }
    }
    // limit(expr, x, a, dir?) — lim with x → a underneath
    if (lower === "limit" && args.length >= 3 && args[1].type === "identifier") {
      const e = a(0),
        v = a(1),
        p = a(2)
      let dirMl = ""
      if (args.length === 4 && args[3].type === "string") {
        const d = args[3].value
        if (d === "+" || d === "right") dirMl = "+"
        else if (d === "-" || d === "left") dirMl = "−"
      }
      const pointMl = dirMl ? `<msup>${p.ml}<mo>${dirMl}</mo></msup>` : p.ml
      return {
        ml: `<munder><mo>lim</mo><mrow>${v.ml}<mo>→</mo>${pointMl}</mrow></munder><mo>&#x2009;</mo>${e.ml}`,
        prec: P.mul,
      }
    }
    // grad(expr, x, y) — ∇(expr)
    if (lower === "grad" && args.length >= 2) {
      const e = a(0)
      return { ml: `<mo>∇</mo><mo>(</mo>${e.ml}<mo>)</mo>`, prec: P.mul }
    }
    // deriv(f, 4): the slope of a named function at a point — f′(4).
    if (
      (lower === "deriv" || lower === "diff") &&
      args.length === 2 &&
      args[0].type === "identifier" &&
      !this.ctx.variables.has(args[0].name) &&
      (args[1].type !== "identifier" || this.ctx.variables.has(args[1].name))
    ) {
      const f = a(0),
        at = a(1)
      return {
        ml: `<msup>${mrow(f.ml)}<mo>′</mo></msup><mo>&#x2061;</mo><mo stretchy="false">(</mo>${at.ml}<mo stretchy="false">)</mo>`,
        prec: P.atom,
      }
    }
    if ((lower === "deriv" || lower === "diff") && args.length === 2 && args[1].type === "identifier") {
      const e = a(0),
        v = a(1)
      return {
        ml: `<mfrac><mi>d</mi><mrow><mi>d</mi>${v.ml}</mrow></mfrac><mo>(</mo>${e.ml}<mo>)</mo>`,
        prec: P.mul,
      }
    }
    if (lower === "piecewise" && args.length >= 2) {
      const emitted = args.map((_, i) => a(i))
      const rows: string[] = []
      const pairs = Math.floor(args.length / 2)
      for (let k = 0; k < pairs; k++)
        rows.push(
          `<mtr><mtd>${emitted[2 * k].ml}</mtd><mtd><mtext class="np-tkw">if&#x2004;</mtext>${emitted[2 * k + 1].ml}</mtd></mtr>`,
        )
      if (args.length % 2 === 1)
        rows.push(
          `<mtr><mtd>${emitted[args.length - 1].ml}</mtd><mtd><mtext class="np-tkw">otherwise</mtext></mtd></mtr>`,
        )
      return {
        ml: `<mrow class="np-cases"><mo fence="true" stretchy="true" form="prefix">{</mo><mtable class="np-cases-table">${rows.join("")}</mtable></mrow>`,
        prec: P.atom,
      }
    }
    // solve("2x + 3 = 11"): typeset the equation itself
    if (lower === "solve" && args[0]?.type === "string") {
      const strSpan = this.cursor?.nextString()
      const eq = equationML(args[0].value, this.ctx)
      if (eq) {
        const rest = args
          .slice(1)
          .map((x) => `<mo>,</mo>${this.emit(x).ml}`)
          .join("")
        return {
          ml: `<mi${this.ctx.styleSymbols ? ' class="np-call"' : ""}${spanAttr(this.ctx, nameSpan)}>solve</mi><mo>&#x2061;</mo>${open()}<mrow${spanAttr(this.ctx, strSpan)}>${eq}</mrow>${rest}${close()}`,
          prec: P.atom,
        }
      }
    }
    const sep = this.ctx.decimal === "," ? ";" : ","
    const inside = args.map((x) => this.emit(x).ml).join(`<mo separator="true">${sep}</mo>`)
    const fnRole = this.ctx.functions?.has(name) || this.ctx.functions?.has(name.toLowerCase()) ? "fn" : "call"
    const { openAttr, closeAttr } = this.callFences(range)
    return {
      ml: `${nameML(name, this.ctx, false, fnRole, nameSpan)}<mo>&#x2061;</mo>${open(openAttr)}${inside}${close(closeAttr)}`,
      prec: P.atom,
    }
  }
}

/** `2x + 3 = 11` inside solve(): both sides typeset (no draggable numbers). */
function equationML(eq: string, ctx: TypesetContext): string | null {
  const sides = parseEquation(eq)
  if (!sides) return null
  try {
    const left = new Emitter(ctx, []).emit(sides.lhs).ml
    const right = new Emitter(ctx, []).emit(sides.rhs).ml
    return `${left}${rel("=")}${right}`
  } catch {
    return null
  }
}

const ASSIGN = /^(\s*)([a-zA-Z_\u0370-\u03FF]\w*)(\s*)(=|:)(?!=)(\s*)(.+)$/
const FN_DEF = /^(\s*)([a-zA-Z_]\w*)(\s*\()([^)]*)(\)\s*)=(?![=>])(\s*)(.+)$/

/**
 * Where the name a line defines sits in its input (`v` in `v = 20 m/s`, `f` in
 * `f(x) = x^2`), so raw source can wear the same definition accent as notation.
 */
export function definedNameSpan(input: string): Span | null {
  const fn = input.match(FN_DEF)
  if (
    fn &&
    fn[4]
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .every((p) => /^[a-zA-Z_]\w*$/.test(p))
  ) {
    return [fn[1].length, fn[1].length + fn[2].length]
  }
  const assign = input.match(ASSIGN)
  return assign ? [assign[1].length, assign[1].length + assign[2].length] : null
}

/** Typeset one notebook line, or null to leave it as typed. */
export function typesetLine(line: string, ctx: TypesetContext): TypesetLine | null {
  const arrow = answerArrowIndex(line)
  const input = (arrow === -1 ? line : line.slice(0, arrow)).replace(/\s+$/, "")
  if (!input.trim() || /(\+=|-=|\*=|\/=)/.test(input)) return null

  // `… =` mid-way to typing `=>`: the formula stays drawn and the "=" shows
  // as it will once the answer arrives — the line never drops to raw source.
  if (arrow === -1 && /[^=<>!:]\s*=$/.test(input)) {
    const eqAt = input.length - 1
    const head = typesetLine(input.slice(0, eqAt), ctx)
    if (head) {
      const eq = `<mo lspace="0.3em" rspace="0" class="np-pending-eq"${spanAttr(ctx, [eqAt, eqAt + 1])}>=</mo>`
      return { ...head, mathml: head.mathml + eq, replaces: input.length }
    }
  }

  let lhs = ""
  let exprText = input
  let exprOffset = 0
  // `solve(f(x) = 0)` looks like a definition but its "parameters" aren't
  // names: it is an ordinary expression.
  const fnMatch = input.match(FN_DEF)
  const fn =
    fnMatch &&
    fnMatch[4]
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .every((p) => /^[a-zA-Z_]\w*$/.test(p))
      ? fnMatch
      : null
  const assign = fn ? null : input.match(ASSIGN)
  if (fn) {
    const [, lead, name, openP, params, closeP, , body] = fn
    const ps = params
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
    // A parameter is a symbol of its function: chipped in the header and the body alike.
    ctx = { ...ctx, variables: new Set([...ctx.variables, ...ps]) }
    const nameStart = lead.length
    const paramsStart = nameStart + name.length + openP.length
    let pCursor = 0
    const paramML = ps.map((p) => {
      const idx = params.indexOf(p, pCursor)
      const pSpan: Span | null = idx >= 0 ? [paramsStart + idx, paramsStart + idx + p.length] : null
      if (idx >= 0) pCursor = idx + p.length
      return nameML(p, ctx, false, undefined, pSpan)
    })
    const eqPos = paramsStart + params.length + closeP.length
    const eqSpan: Span = [eqPos, eqPos + 1]
    lhs = `${nameML(name, ctx, false, "fn", [nameStart, nameStart + name.length], false, true)}<mo>&#x2061;</mo>${open()}${paramML.join("<mo>,</mo>")}${close()}${sourceSpacedOp(rel("=", spanAttr(ctx, eqSpan)), "=", spanAttr(ctx, eqSpan), ctx.styleSymbols ? input : undefined, eqSpan)}`
    exprOffset = input.length - body.length
    exprText = body
  } else if (assign) {
    const [, lead, written, sp1, , , rhs] = assign
    // `θ = 35 deg` defines `theta`: same symbol, same chip, same colour.
    const name = written.replace(/^[\u0370-\u03FF]/, (glyph) => GLYPH_NAMES[glyph] ?? glyph)
    const nameStart = lead.length
    const eqPos = nameStart + written.length + sp1.length
    const eqSpan: Span = [eqPos, eqPos + 1]
    lhs = `${nameML(name, ctx, false, "var", [nameStart, nameStart + written.length], false, true)}${sourceSpacedOp(rel("=", spanAttr(ctx, eqSpan)), "=", spanAttr(ctx, eqSpan), ctx.styleSymbols ? input : undefined, eqSpan)}`
    exprOffset = input.length - rhs.length
    exprText = rhs
  }

  let ast: AstNode
  // Typed grouping is tracked only where it is rendered: the editor's own
  // typesetting (both active and inactive) and the server-rendered demo, all
  // of which carry source spans. Prose/export typesetting keeps precedence
  // brackets, so it needs no parse metadata at all.
  const groups = ctx.styleSymbols && exprText.includes("(") ? (new WeakMap() as SourceGroups) : undefined
  const calls = ctx.styleSymbols ? (new WeakMap() as SourceCalls) : undefined
  const spans: SourceNumbers = new WeakMap()
  try {
    ast = parseExpression(delocalize(exprText, ctx.decimal), groups, calls, spans)
  } catch {
    return null
  }
  const numbers: TypesetNumber[] = []
  const cursor = ctx.styleSymbols ? new SourceCursor(exprText, exprOffset) : undefined
  try {
    const out = new Emitter(ctx, numbers, cursor, input, groups, exprOffset, calls, spans).emit(ast)
    // `v = 20 m/s // launch speed`: the note stays on the page, quietly.
    const note = ctx.styleSymbols && /\/\/|#/.test(input) ? trailingComment(input) : ""
    const noteMl = note ? `<mtext class="np-line-note">${esc(note)}</mtext>` : ""
    return { mathml: lhs + out.ml + noteMl, replaces: input.length, numbers }
  } catch (e) {
    if (e instanceof Unsupported) return null
    throw e
  }
}

/** Typeset one inline math expression (from `$...` in prose) or null if it doesn't parse. */
export function typesetInlineMath(expr: string, ctx: TypesetContext): string | null {
  const trimmed = expr.trim()
  if (!trimmed) return null
  try {
    const source = delocalize(trimmed, ctx.decimal)
    return equationML(source, ctx) ?? new Emitter(ctx, []).emit(parseExpression(source)).ml
  } catch {
    return null
  }
}

const GLYPH_NAMES = Object.fromEntries(Object.entries(GREEK).map(([name, glyph]) => [glyph, name]))

/**
 * A show-your-work step (`π × r^2`, `25 × π`, `x = 2`) as MathML, so the
 * working reads in the same notation as the line it explains. Null when the
 * step isn't plain math (prose, lists, dates): it then stays as text.
 */
export function typesetStep(step: string, ctx: Omit<TypesetContext, "styleSymbols">): string | null {
  // MathML number tokens cannot wrap. Keep long integers selectable as flowing text.
  if (/\d{24}/.test(step)) return null
  // `x = −2, x = 2`: a list of solutions, each in the notation of the line.
  const solutions = step.split(", ")
  if (solutions.length > 1 && solutions.every((part) => /^[^\s()[\]"]+ [=≈] [^()[\]"]+$/.test(part))) {
    const drawn = solutions.map((part) => {
      const [name, relation, ...rest] = part.split(" ")
      const math = typesetStep(`${name} = ${rest.join(" ")}`, ctx)
      return math && relation === "≈" ? math.replace(">=<", ">≈<") : math
    })
    return drawn.every((part) => part !== null)
      ? drawn.join('<mo separator="true">,</mo><mspace width="0.4em"/>')
      : null
  }
  const source = step
    .replace(/×|·/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/√\(/g, "sqrt(")
    .replace(/∛\(/g, "cbrt(")
    .replace(/[\u0370-\u03FF]/g, (glyph) => GLYPH_NAMES[glyph] ?? glyph)
  if (/[^\x20-\x7E]/.test(source) || /\[|"|;/.test(source)) return null
  try {
    const t = typesetLine(source, { ...ctx, styleSymbols: true })
    if (!t || t.replaces < source.trimEnd().length) return null
    // Work is read, not edited: no draggable numbers or click targets.
    return t.mathml.replace(/ data-np-k="\d+"/g, "").replace(/ data-np-src="[^"]*"/g, "")
  } catch {
    return null
  }
}

/**
 * An answer that is itself notation — a matrix, or a symbolic result like
 * `2sin(x) * cos(x)` — as MathML; null for plain values, which stay text.
 * `cell` formats one matrix entry exactly as the text answer would.
 */
export function typesetAnswer(
  value: unknown,
  shown: string,
  ctx: Omit<TypesetContext, "styleSymbols">,
  cell: (entry: unknown) => string,
): string | null {
  if (Array.isArray(value) && value.length > 0 && value.length <= 8 && value.every((row) => Array.isArray(row))) {
    const width = (value[0] as unknown[]).length
    if (!width || width > 8 || !value.every((row) => (row as unknown[]).length === width)) return null
    const rows = (value as unknown[][]).map(
      (row) => `<mtr>${row.map((entry) => `<mtd><mn>${esc(cell(entry))}</mn></mtd>`).join("")}</mtr>`,
    )
    return `<mrow><mo fence="true" stretchy="true">[</mo><mtable class="np-matrix">${rows.join("")}</mtable><mo fence="true" stretchy="true">]</mo></mrow>`
  }
  if (
    typeof value === "string" &&
    (shown === value || shown.endsWith(` = ${value}`)) &&
    /[a-zA-Z]/.test(value) &&
    /[(^*/+]/.test(value)
  ) {
    // `x^3 / 3 + C` — an antiderivative keeps its constant. A product of
    // factors reads as written on paper: `2 sin(x) cos(x)`, no ×.
    // A solve answer keeps its `t = ` in front.
    return typesetStep(shown.replace(/\s*\*\s*(?=[a-zA-Z(])/g, " "), ctx)
  }
  return null
}

/** Is one fraction inside another (`a / (b / c)` stacked twice)? */
function nestedFraction(mathml: string): boolean {
  let depth = 0
  for (const m of mathml.matchAll(/<(\/?)mfrac\b/g)) {
    if (m[1]) depth--
    else if (++depth > 1) return true
  }
  return false
}

/**
 * The line-height class for a typeset line. The editor applies it whether or
 * not the caret is on the line, so a line never changes height while edited.
 */
export function lineClass(mathml: string): string {
  const fraction = mathml.includes("<mfrac")
  const tall =
    /<(?:msubsup|munderover|munder|mover)\b/.test(mathml) ||
    (fraction && /<(?:msup|msqrt|mroot)\b/.test(mathml)) ||
    nestedFraction(mathml)
  return tall ? "np-line-math np-line-frac np-line-tall" : fraction ? "np-line-math np-line-frac" : "np-line-math"
}
