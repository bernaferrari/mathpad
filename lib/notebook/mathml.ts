/**
 * Typeset a notebook line as MathML: `(a + b) / (2 * g)` becomes a stacked
 * fraction, `sqrt(x^2 + 1)` a radical, `v0` a subscript, `theta` θ.
 *
 * Built from the engine's own parse tree, so what you see is what was
 * computed. Numbers come from the source text (12.50 stays 12.50, 3,5 stays
 * 3,5) and remember where they are, so they stay draggable when typeset.
 * Anything it can't render faithfully returns null — the line stays as typed.
 */
import { parseExpression, type AstNode } from "../math/parse"
import { isUnitName } from "../math/units"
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

export interface TypesetContext {
  decimal: DecimalMark
  /** Names the notebook defines as values (they shadow unit names). */
  variables: Set<string>
  /** Custom functions defined in the notebook. */
  functions?: Set<string>
  /** Annotate defined variables/functions and source character spans for click-to-edit. */
  styleSymbols?: boolean
}

type Span = [number, number]

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const CONSTANTS: Record<string, string> = { pi: "π", tau: "τ", phi: "φ", inf: "∞", infinity: "∞" }
const OPS: Record<string, string> = { "+": "+", "-": "−", "=": "=", "==": "=", "!=": "≠", ">=": "≥", "<=": "≤", ">": "&gt;", "<": "&lt;", mod: "mod", "%": "mod" }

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
/** Function-call brackets stay text-sized; grouping brackets may stretch. */
const open = `<mo stretchy="false">(</mo>`
const close = `<mo stretchy="false">)</mo>`
const paren = (o: Out, min: number) => (o.prec < min ? `<mo>(</mo>${o.ml}<mo>)</mo>` : o.ml)

function symbolClass(name: string, ctx: TypesetContext, role?: "var" | "fn"): string {
  if (!ctx.styleSymbols) return ""
  if (role === "fn" || ctx.functions?.has(name) || ctx.functions?.has(name.toLowerCase())) return "np-fn"
  if (role === "var" || ctx.variables.has(name)) return "np-var"
  return ""
}

function nameML(
  name: string,
  ctx: TypesetContext,
  asUnit = false,
  role?: "var" | "fn",
  span?: Span | null,
  nested = false,
): string {
  const src = spanAttr(ctx, span)
  if (asUnit) return `<mi mathvariant="normal" class="np-tunit"${src}>${esc(name)}</mi>`
  const cls = symbolClass(name, ctx, role)
  // Dependency tracing finds symbols by name; a subscript's base is not the symbol itself.
  const attr = (cls ? ` class="${cls}"${nested ? "" : ` data-np-name="${esc(name)}"`}` : "") + src
  const greek = Object.hasOwn(GREEK, name) ? GREEK[name] : Object.hasOwn(CONSTANTS, name) ? CONSTANTS[name] : undefined
  if (greek) return `<mi${attr}>${greek}</mi>`
  // v0, x_1, theta_2 → subscripts
  const sub = name.match(/^([a-zA-Z]+?)_?(\d+|[a-zA-Z])$/)
  if (sub && name.includes("_")) return `<msub${attr}>${nameML(sub[1], ctx, false, role, null, true)}<mi>${esc(sub[2])}</mi></msub>`
  const digits = name.match(/^([a-zA-Z]+)(\d+)$/)
  if (digits) return `<msub${attr}>${nameML(digits[1], ctx, false, role, null, true)}<mn>${digits[2]}</mn></msub>`
  return `<mi${attr}>${esc(name)}</mi>`
}

/** Monotonic left-to-right scanner that maps emitted tokens back to source character spans. */
class SourceCursor {
  pos = 0
  private masked: string
  constructor(private raw: string, private base: number) {
    this.masked = codeMask(raw)
  }

  advanceTo(lineOffset: number) {
    const relOffset = lineOffset - this.base
    if (relOffset > this.pos) this.pos = relOffset
  }

  nextIdent(name: string): Span | null {
    const re = new RegExp(`\\b${escRe(name)}\\b`, "g")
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
    if (this.masked.startsWith(op, start)) {
      this.pos = start + op.length
      return [this.base + start, this.base + this.pos]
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

class Emitter {
  k = 0
  constructor(
    private ctx: TypesetContext,
    private numbers: TypesetNumber[],
    private numbersOk: boolean,
    private cursor?: SourceCursor,
  ) {}

  number(value: number): Out {
    const i = this.k++
    const src = this.numbers[i]
    if (this.numbersOk && src) {
      this.cursor?.advanceTo(src.start + src.text.length)
      return { ml: `<mn data-np-k="${i}">${esc(src.text)}</mn>`, prec: P.atom }
    }
    return { ml: `<mn>${esc(String(value))}</mn>`, prec: P.atom }
  }

  isUnit(node: AstNode) {
    return node.type === "identifier" && !this.ctx.variables.has(node.name) && isUnitName(node.name)
  }

  emit(node: AstNode): Out {
    switch (node.type) {
      case "number":
        return this.number(node.value)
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
        if (node.op === "-") return { ml: `<mo lspace="0" rspace="0.05em"${spanAttr(this.ctx, opSpan)}>−</mo>${paren(inner, P.neg)}`, prec: P.neg }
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
            parts.push(`<mo lspace="0.3em" rspace="0.3em"${spanAttr(this.ctx, opSpan)}>${operators[rawOp]}</mo>`)
          }
          parts.push(this.emit(operand).ml)
        })
        return { ml: parts.join(""), prec: P.cmp }
      }
      case "binary":
        return this.binary(node)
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
        return this.call(node.name, node.args)
      case "array": {
        const rows = node.elements
        if (rows.length > 0 && rows.every((r) => r.type === "array" && r.elements.length === (rows[0] as any).elements.length)) {
          const table = rows
            .map((r) => `<mtr>${(r as any).elements.map((c: AstNode) => `<mtd>${this.emit(c).ml}</mtd>`).join("")}</mtr>`)
            .join("")
          return { ml: `<mrow><mo>[</mo><mtable>${table}</mtable><mo>]</mo></mrow>`, prec: P.atom }
        }
        const sep = this.ctx.decimal === "," ? ";" : ","
        return { ml: `<mo>[</mo>${rows.map((e) => this.emit(e).ml).join(`<mo separator="true">${sep}</mo>`)}<mo>]</mo>`, prec: P.atom }
      }
      default:
        throw new Unsupported()
    }
  }

  binary(node: Extract<AstNode, { type: "binary" }>): Out {
    const { op } = node
    if (op === "/") {
      const left = this.emit(node.left)
      const opSpan = this.cursor?.nextOp("/")
      const right = this.emit(node.right)
      return { ml: `<mfrac${spanAttr(this.ctx, opSpan)}>${mrow(left.ml)}${mrow(right.ml)}</mfrac>`, prec: P.frac }
    }
    if (op === "^") {
      const base = this.emit(node.left)
      const opSpan = this.cursor?.nextOp("^")
      const exp = this.emit(node.right)
      return { ml: `<msup${spanAttr(this.ctx, opSpan)}>${mrow(paren(base, P.atom))}${mrow(exp.ml)}</msup>`, prec: P.pow }
    }
    if (op === "*") {
      const left = this.emit(node.left)
      const isUnit = this.isUnit(node.right)
      const implicit =
        node.left.type === "number" &&
        ((node.right.type === "identifier" && (node.right as any).unit) || node.right.type === "call")
      const opSpan = !isUnit && !implicit ? this.cursor?.nextOp("*") : null
      const right = this.emit(node.right)
      // 5 km: a quantity — thin space, upright unit
      if (isUnit) return { ml: `${paren(left, P.mul)}<mspace width="0.2em"/>${right.ml}`, prec: P.mul }
      // 2x, 3(a + b): implicit multiplication, as written
      if (implicit) return { ml: `${left.ml}<mo>&#x2062;</mo>${paren(right, P.pow)}`, prec: P.mul }
      return { ml: `${paren(left, P.mul)}${bin("×", spanAttr(this.ctx, opSpan))}${paren(right, P.neg)}`, prec: P.mul }
    }
    const symbol = OPS[op]
    if (!symbol) throw new Unsupported()
    const prec = op === "+" || op === "-" ? P.add : op === "mod" || op === "%" ? P.mul : P.cmp
    const left = this.emit(node.left)
    const opSpan = op === "mod" ? this.cursor?.nextIdent("mod") : this.cursor?.nextOp(op)
    const right = this.emit(node.right)
    const mo = prec === P.cmp ? rel(symbol, spanAttr(this.ctx, opSpan)) : bin(symbol, spanAttr(this.ctx, opSpan))
    return { ml: `${paren(left, prec)}${mo}${paren(right, prec + 1)}`, prec }
  }

  call(name: string, args: AstNode[]): Out {
    const lower = name.toLowerCase()
    const nameSpan = this.cursor?.nextIdent(name)
    const a = (i: number) => this.emit(args[i])
    if (lower === "sqrt" && args.length === 1) return { ml: `<msqrt${spanAttr(this.ctx, nameSpan)}>${a(0).ml}</msqrt>`, prec: P.atom }
    if (lower === "cbrt" && args.length === 1) return { ml: `<mroot${spanAttr(this.ctx, nameSpan)}>${mrow(a(0).ml)}<mn>3</mn></mroot>`, prec: P.atom }
    if (lower === "nthroot" && args.length === 2) return { ml: `<mroot${spanAttr(this.ctx, nameSpan)}>${mrow(a(0).ml)}${mrow(a(1).ml)}</mroot>`, prec: P.atom }
    if (lower === "abs" && args.length === 1) return { ml: `<mo${spanAttr(this.ctx, nameSpan)}>|</mo>${a(0).ml}<mo>|</mo>`, prec: P.atom }
    if (lower === "norm" && args.length === 1) return { ml: `<mo${spanAttr(this.ctx, nameSpan)}>‖</mo>${a(0).ml}<mo>‖</mo>`, prec: P.atom }
    if (lower === "norm" && args.length === 2) return { ml: `<msub><mrow><mo${spanAttr(this.ctx, nameSpan)}>‖</mo>${a(0).ml}<mo>‖</mo></mrow><mrow>${a(1).ml}</mrow></msub>`, prec: P.atom }
    if (lower === "floor" && args.length === 1) return { ml: `<mo${spanAttr(this.ctx, nameSpan)}>⌊</mo>${a(0).ml}<mo>⌋</mo>`, prec: P.atom }
    if (lower === "ceil" && args.length === 1) return { ml: `<mo${spanAttr(this.ctx, nameSpan)}>⌈</mo>${a(0).ml}<mo>⌉</mo>`, prec: P.atom }
    // sum(expr, i, a, b) / prod(expr, i, a, b): emit in source order so data-np-k stays aligned
    if ((lower === "sum" || lower === "prod") && args.length === 4 && args[1].type === "identifier") {
      const e = a(0), v = a(1), lo = a(2), hi = a(3)
      const sym = lower === "sum" ? "∑" : "∏"
      return {
        ml: `<munderover><mo largeop="true">${sym}</mo><mrow>${v.ml}<mo>=</mo>${lo.ml}</mrow><mrow>${hi.ml}</mrow></munderover><mrow>${e.ml}</mrow>`,
        prec: P.mul,
      }
    }
    if (lower === "integrate") {
      if (args.length === 4 && args[1].type === "identifier") {
        const e = a(0), v = a(1), lo = a(2), hi = a(3)
        return {
          ml: `<msubsup><mo largeop="true">∫</mo><mrow>${lo.ml}</mrow><mrow>${hi.ml}</mrow></msubsup><mrow>${e.ml}</mrow><mspace width="0.18em"/><mi>d</mi>${v.ml}`,
          prec: P.mul,
        }
      }
      if (args.length === 3) {
        const f = a(0), lo = a(1), hi = a(2)
        return {
          ml: `<msubsup><mo largeop="true">∫</mo><mrow>${lo.ml}</mrow><mrow>${hi.ml}</mrow></msubsup><mrow>${f.ml}</mrow><mspace width="0.18em"/><mi>d</mi><mi>x</mi>`,
          prec: P.mul,
        }
      }
      if (args.length === 2 && args[1].type === "identifier") {
        const e = a(0), v = a(1)
        return {
          ml: `<mo largeop="true">∫</mo><mrow>${e.ml}</mrow><mspace width="0.18em"/><mi>d</mi>${v.ml}`,
          prec: P.mul,
        }
      }
    }
    // limit(expr, x, a, dir?) — lim with x → a underneath
    if (lower === "limit" && args.length >= 3 && args[1].type === "identifier") {
      const e = a(0), v = a(1), p = a(2)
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
    if ((lower === "deriv" || lower === "diff") && args.length === 2 && args[1].type === "identifier") {
      const e = a(0), v = a(1)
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
        rows.push(`<mtr><mtd>${emitted[2 * k].ml}</mtd><mtd><mtext>if&#x2004;</mtext>${emitted[2 * k + 1].ml}</mtd></mtr>`)
      if (args.length % 2 === 1)
        rows.push(`<mtr><mtd>${emitted[args.length - 1].ml}</mtd><mtd><mtext>otherwise</mtext></mtd></mtr>`)
      return { ml: `<mrow><mo>{</mo><mtable>${rows.join("")}</mtable></mrow>`, prec: P.atom }
    }
    // solve("2x + 3 = 11"): typeset the equation itself
    if (lower === "solve" && args[0]?.type === "string") {
      const strSpan = this.cursor?.nextString()
      const eq = equationML(args[0].value, this.ctx)
      if (eq) {
        const rest = args.slice(1).map((x) => `<mo>,</mo>${this.emit(x).ml}`).join("")
        return { ml: `<mi${spanAttr(this.ctx, nameSpan)}>solve</mi><mo>&#x2061;</mo>${open}<mrow${spanAttr(this.ctx, strSpan)}>${eq}</mrow>${rest}${close}`, prec: P.atom }
      }
    }
    const sep = this.ctx.decimal === "," ? ";" : ","
    const inside = args.map((x) => this.emit(x).ml).join(`<mo separator="true">${sep}</mo>`)
    const fnRole = this.ctx.functions?.has(name) || this.ctx.functions?.has(name.toLowerCase()) ? "fn" : undefined
    return { ml: `${nameML(name, this.ctx, false, fnRole, nameSpan)}<mo>&#x2061;</mo>${open}${inside}${close}`, prec: P.atom }
  }
}

/** `2x + 3 = 11` inside solve(): both sides typeset (no draggable numbers). */
function equationML(eq: string, ctx: TypesetContext): string | null {
  const parts = eq.split("=")
  if (parts.length !== 2) return null
  try {
    const sides = parts.map((p) => new Emitter(ctx, [], false).emit(parseExpression(p.trim())).ml)
    return `${sides[0]}${rel("=")}${sides[1]}`
  } catch {
    return null
  }
}

const NUMBER_RE = {
  // A letter may follow (2x = 2·x); 6.02e23 is one number.
  ".": /(?<![\w.])\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
  ",": /(?<![\w.,])\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?(?![\d.])/g,
}

/** Numbers in source order, skipping "quoted" text (solve's equation). */
function sourceNumbers(input: string, offset: number, decimal: DecimalMark): TypesetNumber[] {
  const masked = codeMask(input)
  return [...masked.matchAll(NUMBER_RE[decimal])].map((m) => ({ start: offset + m.index!, text: input.slice(m.index!, m.index! + m[0].length) }))
}

function countNumbers(node: AstNode): number {
  switch (node.type) {
    case "comparison":
      return node.operands.reduce((n, value) => n + countNumbers(value), 0)
    case "number":
      return 1
    case "binary":
    case "pipe":
      return countNumbers(node.left) + countNumbers(node.right)
    case "unary":
    case "postfix":
    case "convert":
      return countNumbers(node.expr)
    case "call":
      return node.args.reduce((n, a) => n + (a.type === "string" ? 0 : countNumbers(a)), 0)
    case "array":
      return node.elements.reduce((n, e) => n + countNumbers(e), 0)
    default:
      return 0
  }
}

const ASSIGN = /^(\s*)([a-zA-Z_]\w*)(\s*)(=|:)(?!=)(\s*)(.+)$/
const FN_DEF = /^(\s*)([a-zA-Z_]\w*)(\s*\()([^)]*)(\)\s*)=(?![=>])(\s*)(.+)$/

/** Typeset one notebook line, or null to leave it as typed. */
export function typesetLine(line: string, ctx: TypesetContext): TypesetLine | null {
  const arrow = answerArrowIndex(line)
  const input = (arrow === -1 ? line : line.slice(0, arrow)).replace(/\s+$/, "")
  if (!input.trim() || /(\+=|-=|\*=|\/=)/.test(input)) return null

  let lhs = ""
  let exprText = input
  let exprOffset = 0
  const fn = input.match(FN_DEF)
  const assign = fn ? null : input.match(ASSIGN)
  if (fn) {
    const [, lead, name, openP, params, closeP, , body] = fn
    const ps = params.split(",").map((p) => p.trim()).filter(Boolean)
    if (!ps.every((p) => /^[a-zA-Z_]\w*$/.test(p))) return null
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
    lhs = `${nameML(name, ctx, false, "fn", [nameStart, nameStart + name.length])}<mo>&#x2061;</mo>${open}${paramML.join("<mo>,</mo>")}${close}${rel("=", spanAttr(ctx, [eqPos, eqPos + 1]))}`
    exprOffset = input.length - body.length
    exprText = body
  } else if (assign) {
    const [, lead, name, sp1, , , rhs] = assign
    const nameStart = lead.length
    const eqPos = nameStart + name.length + sp1.length
    lhs = `${nameML(name, ctx, false, "var", [nameStart, nameStart + name.length])}${rel("=", spanAttr(ctx, [eqPos, eqPos + 1]))}`
    exprOffset = input.length - rhs.length
    exprText = rhs
  }

  let ast: AstNode
  try {
    ast = parseExpression(delocalize(exprText, ctx.decimal))
  } catch {
    return null
  }
  const numbers = sourceNumbers(exprText, exprOffset, ctx.decimal)
  const numbersOk = numbers.length === countNumbers(ast)
  const cursor = ctx.styleSymbols ? new SourceCursor(exprText, exprOffset) : undefined
  try {
    const out = new Emitter(ctx, numbers, numbersOk, cursor).emit(ast)
    return { mathml: lhs + out.ml, replaces: input.length, numbers: numbersOk ? numbers : [] }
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
    const equation = trimmed.match(/^(.+?)(?<![<>!=])\s*=\s*(?!=)(.+)$/)
    if (equation) {
      const left = new Emitter(ctx, [], false).emit(parseExpression(delocalize(equation[1].trim(), ctx.decimal))).ml
      const right = new Emitter(ctx, [], false).emit(parseExpression(delocalize(equation[2].trim(), ctx.decimal))).ml
      return `${left}${rel("=")}${right}`
    }
    return new Emitter(ctx, [], false).emit(parseExpression(delocalize(trimmed, ctx.decimal))).ml
  } catch {
    return null
  }
}
