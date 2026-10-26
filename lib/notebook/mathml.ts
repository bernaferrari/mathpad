/**
 * Typeset a notebook line as MathML: `(a + b) / (2 * g)` becomes a stacked
 * fraction, `sqrt(x^2 + 1)` a radical, `v0` a subscript, `theta` θ.
 *
 * Built from the engine's own parse tree, so what you see is what was
 * computed. Numbers come from the source text (12.50 stays 12.50, 3,5 stays
 * 3,5) and remember where they are, so they stay draggable when typeset.
 * Anything it can't render faithfully returns null — the line stays as typed.
 */
import { isUnitName, parseExpression, type AstNode } from "@/lib/calculator"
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
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const CONSTANTS: Record<string, string> = { pi: "π", tau: "τ", phi: "φ", inf: "∞", infinity: "∞" }
const OPS: Record<string, string> = { "+": "+", "-": "−", "==": "=", "!=": "≠", ">=": "≥", "<=": "≤", ">": "&gt;", "<": "&lt;", mod: "mod", "%": "mod" }

// Precedence for deciding where brackets are needed.
const P = { cmp: 1, add: 2, mul: 3, neg: 4, pow: 5, frac: 6, atom: 7 }

class Unsupported extends Error {}

interface Out {
  ml: string
  prec: number
}

const mrow = (ml: string) => `<mrow>${ml}</mrow>`
/** Binary operators and relations get the breathing room typeset math has. */
const bin = (sym: string) => `<mo lspace="0.22em" rspace="0.22em">${sym}</mo>`
const rel = (sym: string) => `<mo lspace="0.3em" rspace="0.3em">${sym}</mo>`
/** Function-call brackets stay text-sized; grouping brackets may stretch. */
const open = `<mo stretchy="false">(</mo>`
const close = `<mo stretchy="false">)</mo>`
const paren = (o: Out, min: number) => (o.prec < min ? `<mo>(</mo>${o.ml}<mo>)</mo>` : o.ml)

function nameML(name: string, ctx: TypesetContext, asUnit = false): string {
  if (asUnit) return `<mi mathvariant="normal" class="np-tunit">${esc(name)}</mi>`
  const greek = Object.hasOwn(GREEK, name) ? GREEK[name] : Object.hasOwn(CONSTANTS, name) ? CONSTANTS[name] : undefined
  if (greek) return `<mi>${greek}</mi>`
  // v0, x_1, theta_2 → subscripts
  const sub = name.match(/^([a-zA-Z]+?)_?(\d+|[a-zA-Z])$/)
  if (sub && name.includes("_")) return `<msub>${nameML(sub[1], ctx)}<mi>${esc(sub[2])}</mi></msub>`
  const digits = name.match(/^([a-zA-Z]+)(\d+)$/)
  if (digits) return `<msub>${nameML(digits[1], ctx)}<mn>${digits[2]}</mn></msub>`
  return `<mi>${esc(name)}</mi>`
}

class Emitter {
  k = 0
  constructor(
    private ctx: TypesetContext,
    private numbers: TypesetNumber[],
    private numbersOk: boolean,
  ) {}

  number(value: number): Out {
    const i = this.k++
    const src = this.numbers[i]
    if (this.numbersOk && src) return { ml: `<mn data-np-k="${i}">${esc(src.text)}</mn>`, prec: P.atom }
    return { ml: `<mn>${esc(String(value))}</mn>`, prec: P.atom }
  }

  isUnit(node: AstNode) {
    return node.type === "identifier" && !this.ctx.variables.has(node.name) && isUnitName(node.name)
  }

  emit(node: AstNode): Out {
    switch (node.type) {
      case "number":
        return this.number(node.value)
      case "identifier":
        return { ml: nameML(node.name, this.ctx, this.isUnit(node)), prec: P.atom }
      case "string":
        return { ml: `<mtext>“${esc(node.value)}”</mtext>`, prec: P.atom }
      case "unary": {
        const inner = this.emit(node.expr)
        if (node.op === "-") return { ml: `<mo lspace="0" rspace="0.05em">−</mo>${paren(inner, P.neg)}`, prec: P.neg }
        if (node.op === "+") return inner
        if (node.op === "!") return { ml: `<mo>¬</mo>${paren(inner, P.neg)}`, prec: P.neg }
        throw new Unsupported()
      }
      case "postfix": {
        const inner = this.emit(node.expr)
        return { ml: `${paren(inner, P.atom)}<mo>${node.op}</mo>`, prec: P.frac }
      }
      case "comparison": {
        const operators: Record<string, string> = {">": ">", "<": "&lt;", ">=": "≥", "<=": "≤", "==": "=", "!=": "≠"}
        return {ml: node.operands.map((operand, i) => `${i ? `<mo lspace="0.3em" rspace="0.3em">${operators[node.operators[i-1]]}</mo>` : ""}${this.emit(operand).ml}`).join(""), prec: P.cmp}
      }
      case "binary":
        return this.binary(node)
      case "convert": {
        const inner = this.emit(node.expr)
        return {
          ml: `${paren(inner, P.add)}<mtext>&#x2004;${esc(node.keyword)}&#x2004;</mtext>${nameML(node.unit, this.ctx, true)}`,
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
      return { ml: `<mfrac>${mrow(this.emit(node.left).ml)}${mrow(this.emit(node.right).ml)}</mfrac>`, prec: P.frac }
    }
    if (op === "^") {
      const base = this.emit(node.left)
      const exp = this.emit(node.right)
      return { ml: `<msup>${mrow(paren(base, P.atom))}${mrow(exp.ml)}</msup>`, prec: P.pow }
    }
    if (op === "*") {
      const left = this.emit(node.left)
      const right = this.emit(node.right)
      // 5 km: a quantity — thin space, upright unit
      if (this.isUnit(node.right)) return { ml: `${paren(left, P.mul)}<mspace width="0.2em"/>${right.ml}`, prec: P.mul }
      // 2x, 3(a + b): implicit multiplication, as written
      const implicit =
        node.left.type === "number" &&
        ((node.right.type === "identifier" && (node.right as any).unit) || node.right.type === "call")
      if (implicit) return { ml: `${left.ml}<mo>&#x2062;</mo>${paren(right, P.pow)}`, prec: P.mul }
      return { ml: `${paren(left, P.mul)}${bin("×")}${paren(right, P.neg)}`, prec: P.mul }
    }
    const symbol = OPS[op]
    if (!symbol) throw new Unsupported()
    const prec = op === "+" || op === "-" ? P.add : op === "mod" || op === "%" ? P.mul : P.cmp
    const left = this.emit(node.left)
    const right = this.emit(node.right)
    const mo = prec === P.cmp ? rel(symbol) : bin(symbol)
    return { ml: `${paren(left, prec)}${mo}${paren(right, prec + 1)}`, prec }
  }

  call(name: string, args: AstNode[]): Out {
    const lower = name.toLowerCase()
    const a = (i: number) => this.emit(args[i])
    if (lower === "sqrt" && args.length === 1) return { ml: `<msqrt>${a(0).ml}</msqrt>`, prec: P.atom }
    if (lower === "cbrt" && args.length === 1) return { ml: `<mroot>${mrow(a(0).ml)}<mn>3</mn></mroot>`, prec: P.atom }
    if (lower === "nthroot" && args.length === 2) return { ml: `<mroot>${mrow(a(0).ml)}${mrow(a(1).ml)}</mroot>`, prec: P.atom }
    if (lower === "abs" && args.length === 1) return { ml: `<mo>|</mo>${a(0).ml}<mo>|</mo>`, prec: P.atom }
    if (lower === "floor" && args.length === 1) return { ml: `<mo>⌊</mo>${a(0).ml}<mo>⌋</mo>`, prec: P.atom }
    if (lower === "ceil" && args.length === 1) return { ml: `<mo>⌈</mo>${a(0).ml}<mo>⌉</mo>`, prec: P.atom }
    // solve("2x + 3 = 11"): typeset the equation itself
    if (lower === "solve" && args[0]?.type === "string") {
      const eq = equationML(args[0].value, this.ctx)
      if (eq) {
        const rest = args.slice(1).map((x) => `<mo>,</mo>${this.emit(x).ml}`).join("")
        return { ml: `<mi>solve</mi><mo>&#x2061;</mo>${open}${eq}${rest}${close}`, prec: P.atom }
      }
    }
    const sep = this.ctx.decimal === "," ? ";" : ","
    const inside = args.map((x) => this.emit(x).ml).join(`<mo separator="true">${sep}</mo>`)
    return { ml: `${nameML(name, this.ctx)}<mo>&#x2061;</mo>${open}${inside}${close}`, prec: P.atom }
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
const FN_DEF = /^(\s*)([a-zA-Z_]\w*)\s*\(([^)]*)\)(\s*)=(?![=>])(\s*)(.+)$/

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
    const [, lead, name, params, , , body] = fn
    const ps = params.split(",").map((p) => p.trim()).filter(Boolean)
    if (!ps.every((p) => /^[a-zA-Z_]\w*$/.test(p))) return null
    lhs = `${nameML(name, ctx)}<mo>&#x2061;</mo>${open}${ps.map((p) => nameML(p, ctx)).join("<mo>,</mo>")}${close}${rel("=")}`
    exprOffset = input.length - body.length
    exprText = body
    void lead
  } else if (assign) {
    const [, , name, , , , rhs] = assign
    lhs = `${nameML(name, ctx)}${rel("=")}`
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
  try {
    const out = new Emitter(ctx, numbers, numbersOk).emit(ast)
    return { mathml: lhs + out.ml, replaces: input.length, numbers: numbersOk ? numbers : [] }
  } catch (e) {
    if (e instanceof Unsupported) return null
    throw e
  }
}
