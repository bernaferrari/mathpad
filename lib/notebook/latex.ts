/**
 * LaTeX for work steps and whole notebooks — paste into Overleaf, Google Docs
 * (with an equation add-on), Notion, or a lab report.
 *
 * Built on the engine's own parse tree (`parseExpression` from `../math/parse`)
 * so structure is exact: fractions stack, roots nest, matrices become bmatrix.
 */
import { withoutAlignment, type Align } from "./line-format"
import { plainText } from "./inline-format"
import type { Work } from "./explain"
import { findFences } from "./diagrams"
import { formatAnswerDetails, formatValueForCopy } from "./format"
import { GREEK } from "./greek"
import { splitInlineMath, answerArrowIndex, isPictureLine, lineKind, parseImageLine, type LineOutcome } from "./lines"
import { delocalize, getNumberStyle } from "./locale"
import { isArrayNode, parseEquation, parseExpression, type AstNode, type AstNodeOf } from "../math/parse"
import { mapCode } from "../math/source"
import { isUnitName } from "../math/units"

const TEX_FUNCS = new Set([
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
  "exp",
  "det",
  "min",
  "max",
])

// Precedence — mirrors mathml.ts so brackets appear only where needed.
const P = { cmp: 1, add: 2, mul: 3, neg: 4, pow: 5, frac: 6, atom: 7 }

interface LatexCtx {
  comma: boolean
  source?: true
}

function escapeLatexText(text: string): string {
  return text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([#$%&_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
}

// --- display-string normalization ---------------------------------------------

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
}
const GLYPH_TO_NAME: Record<string, string> = {}
for (const [name, glyph] of Object.entries(GREEK)) GLYPH_TO_NAME[glyph] = name

/** Display text (unicode operators, locale numbers, greek glyphs) -> engine syntax. */
function normalizeDisplay(s: string, { comma, source }: LatexCtx): string {
  if (source) return delocalize(s, comma ? "," : ".")
  return mapCode(s, (code) => normalizeDisplayCode(code, comma))
}

function normalizeDisplayCode(code: string, comma: boolean): string {
  let out = code
  // superscript runs after a base: 10²³ -> 10^23, x² -> x^2
  out = out.replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (run) => `^${[...run].map((c) => SUPERSCRIPT_DIGITS[c] ?? "").join("")}`)
  // unicode operators
  out = out.replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/")
  // greek glyphs -> names (skip pi glyph too: π -> pi)
  out = out.replace(/\p{Script=Greek}/gu, (c) => GLYPH_TO_NAME[c] ?? c)
  out = out.replace(/∞/g, " inf ")
  if (comma) {
    // 1 234,5 (NNBSP groups) -> 1234.5 ; decimal comma -> point
    out = out.replace(/(\d) (?=\d{3}\b)/g, "$1")
    out = out.replace(/(\d),(\d)/g, "$1.$2")
  } else {
    // point mode: 1,400 is a digit group
    out = out.replace(/(\d),(?=\d{3}\b)/g, "$1")
  }
  return out
}

// --- number formatting ----------------------------------------------------------

function fmtNum(value: number, ctx: LatexCtx): string {
  if (!Number.isFinite(value)) return String(value)
  const abs = Math.abs(value)
  if (abs >= 1e15 || (abs !== 0 && abs < 1e-6)) {
    const exp = Math.floor(Math.log10(abs))
    const mantissa = value / 10 ** exp
    const m =
      Math.abs(mantissa - Math.round(mantissa)) < 1e-12
        ? String(Math.round(mantissa))
        : String(Number(mantissa.toPrecision(12)))
    return `${m.replace(".", ctx.comma ? "{,}" : ".")} \\times 10^{${exp}}`
  }
  let str = String(value)
  if (!str.includes("e")) {
    const neg = str.startsWith("-")
    if (neg) str = str.slice(1)
    const [int, dec] = str.split(".")
    let out = int
    if (ctx.comma && int.length > 3) {
      out = int.replace(/\B(?=(\d{3})+(?!\d))/g, "\\,")
    }
    if (dec) out += ctx.comma ? `{,}${dec}` : `.${dec}`
    return neg ? `-${out}` : out
  }
  return str
}

// --- identifiers ------------------------------------------------------------------

function texIdentName(name: string): { base: string; sub: string | null } {
  const underscore = name.match(/^([a-zA-Z]+)_(\w+)$/)
  if (underscore) return { base: underscore[1], sub: underscore[2] }
  const digits = name.match(/^([a-zA-Z]+?)(\d+)$/)
  if (digits) return { base: digits[1], sub: digits[2] }
  return { base: name, sub: null }
}

function texBase(name: string, asUnit: boolean): string {
  if (asUnit) return name === "ohm" ? "\\Omega" : `\\mathrm{${name.replace(/_/g, "\\_")}}`
  if (Object.hasOwn(GREEK, name)) return `\\${name}`
  if (["pi", "π"].includes(name)) return "\\pi"
  if (name === "tau") return "\\tau"
  if (name === "phi") return "\\phi"
  if (["inf", "infinity", "∞"].includes(name)) return "\\infty"
  if (name.length === 1) return name
  return `\\mathrm{${name.replace(/_/g, "\\_")}}`
}

function texIdent(name: string, asUnit: boolean): string {
  const { base, sub } = texIdentName(name)
  const baseTex = texBase(base, asUnit)
  if (!sub) return texBase(name, asUnit) === baseTex && base === name ? baseTex : `${baseTex}`
  const subTex = /^\d+$/.test(sub) ? sub : texBase(sub, false).replace(/^\\mathrm\{(.*)\}$/, "$1")
  if (base !== name) return `${baseTex}_{${subTex}}`
  return baseTex
}

/** Compound unit text (m/s^2, kg*m/s^2) -> \mathrm{m}/\mathrm{s}^{2} */
function texUnitString(unit: string): string {
  return unit
    .split(/(\*|·|\/|\(|\))/)
    .map((part) => {
      if (part === "*" || part === "·") return " \\cdot "
      if (part === "/") return "/"
      if (part === "(" || part === ")") return part
      if (!part) return ""
      const pow = part.match(/^([^0-9^]+?)(?:\^(-?\d+))?$/)
      if (!pow) return `\\mathrm{${escapeLatexText(part)}}`
      const base = texBase(pow[1], true)
      return pow[2] ? `${base}^{${pow[2]}}` : base
    })
    .join("")
}

// --- the AST emitter ---------------------------------------------------------------

interface Out {
  tex: string
  prec: number
}

const parenIf = (o: Out, min: number) => (o.prec < min ? `\\left(${o.tex}\\right)` : o.tex)
const groupParenIf = (o: Out, min: number) => (o.prec < min ? `(${o.tex})` : o.tex)

function isUnitNode(node: AstNode): node is AstNodeOf<"identifier"> {
  return node.type === "identifier" && isUnitName(node.name)
}

function astToLatex(node: AstNode, ctx: LatexCtx): Out {
  switch (node.type) {
    case "number": {
      const spelling = node.literal?.replaceAll("_", "")
      const [mantissa, exponent] = spelling?.toLowerCase().split("e") ?? []
      const shown = mantissa?.replace(/^(\d+)(\.\d*)?$/, (_, integer: string, fraction: string | undefined) => {
        if (!ctx.comma) return integer + (fraction ?? "")
        const grouped = ctx.source ? integer : integer.replace(/\B(?=(\d{3})+(?!\d))/g, "\\,")
        return grouped + (fraction ? `{,}${fraction.slice(1)}` : "")
      })
      const tex =
        shown === undefined
          ? fmtNum(node.value, ctx)
          : exponent === undefined
            ? shown
            : `${shown} \\times 10^{${exponent.replace(/^\+/, "")}}`
      return { tex, prec: node.value < 0 ? P.neg : exponent === undefined ? P.atom : P.mul }
    }
    case "string":
      return { tex: `\\text{${escapeLatexText(node.value)}}`, prec: P.atom }
    case "identifier":
      return { tex: texIdent(node.name, isUnitName(node.name) && !!node.unit), prec: P.atom }
    case "unary": {
      const inner = astToLatex(node.expr, ctx)
      if (node.op === "-") return { tex: `-${parenIf(inner, P.neg)}`, prec: P.neg }
      if (node.op === "+") return inner
      if (node.op === "!") return { tex: `\\neg ${parenIf(inner, P.neg)}`, prec: P.neg }
      return { tex: `${node.op}${parenIf(inner, P.neg)}`, prec: P.neg }
    }
    case "postfix": {
      const inner = astToLatex(node.expr, ctx)
      if (node.op === "%") return { tex: `${parenIf(inner, P.atom)}\\%`, prec: P.frac }
      return { tex: `${parenIf(inner, P.atom)}!`, prec: P.frac }
    }
    case "comparison": {
      const OPS: Record<string, string> = {
        "==": "=",
        "=": "=",
        "!=": "\\neq",
        "<=": "\\le",
        ">=": "\\ge",
        "<": "<",
        ">": ">",
      }
      const parts: string[] = []
      node.operands.forEach((operand, i) => {
        if (i) parts.push(` ${OPS[node.operators[i - 1]] ?? node.operators[i - 1]} `)
        parts.push(astToLatex(operand, ctx).tex)
      })
      return { tex: parts.join(""), prec: P.cmp }
    }
    case "binary":
      return binaryLatex(node, ctx)
    case "convert": {
      const inner = astToLatex(node.expr, ctx)
      return {
        tex: `${parenIf(inner, P.add)} \\text{ ${node.keyword} } ${texUnitString(node.unit)}`,
        prec: P.cmp,
      }
    }
    case "call":
      return callLatex(node, ctx)
    case "array": {
      const rows = node.elements
      if (
        rows.length > 0 &&
        rows.every(isArrayNode) &&
        rows.every((r) => r.elements.length === rows[0].elements.length)
      ) {
        const body = rows.map((r) => r.elements.map((c) => astToLatex(c, ctx).tex).join(" & ")).join(" \\\\ ")
        return { tex: `\\begin{bmatrix} ${body} \\end{bmatrix}`, prec: P.atom }
      }
      return { tex: `\\left[${rows.map((e) => astToLatex(e, ctx).tex).join(", ")}\\right]`, prec: P.atom }
    }
    default:
      throw new Error(`unsupported node ${node.type}`)
  }
}

function binaryLatex(node: Extract<AstNode, { type: "binary" }>, ctx: LatexCtx): Out {
  const { op } = node
  if (node.mixed) return { tex: `${astToLatex(node.left, ctx).tex}\\;${astToLatex(node.right, ctx).tex}`, prec: P.mul }
  if (op === "/") {
    const num = astToLatex(node.left, ctx)
    const den = astToLatex(node.right, ctx)
    return { tex: `\\frac{${num.tex}}{${den.tex}}`, prec: P.frac }
  }
  if (op === "^") {
    const base = astToLatex(node.left, ctx)
    const exp = astToLatex(node.right, ctx)
    const baseTex = base.prec < P.atom && base.prec !== P.frac ? `\\left(${base.tex}\\right)` : base.tex
    return { tex: `${baseTex}^{${exp.tex}}`, prec: P.pow }
  }
  if (op === "*") {
    const left = astToLatex(node.left, ctx)
    const right = astToLatex(node.right, ctx)
    // quantity: 5 km, 5 m^2 (unit power on the right)
    const rightIsUnitPower = node.right.type === "binary" && node.right.op === "^" && isUnitNode(node.right.left)
    const unitRight = node.right
    if (node.left.type === "number" && isUnitNode(unitRight) && unitRight.unit)
      return { tex: `${left.tex}\\,${texIdent(unitRight.name, true)}`, prec: P.mul }
    const unitPower = unitRight.type === "binary" && unitRight.op === "^" ? unitRight : undefined
    if (
      node.left.type === "number" &&
      rightIsUnitPower &&
      unitPower &&
      isUnitNode(unitPower.left) &&
      unitPower.left.unit
    ) {
      const unitBase = texIdent(unitPower.left.name, true)
      const exp = astToLatex(unitPower.right, ctx)
      return { tex: `${left.tex}\\,${unitBase}^{${exp.tex}}`, prec: P.mul }
    }
    // implicit: 2x (single ascii letter), 3(x + 1), 2f(x)
    const implicitRight =
      (node.right.type === "identifier" && /^[a-zA-Z]$/.test(node.right.name) && !isUnitName(node.right.name)) ||
      (node.right.type === "binary" && (node.right.op === "+" || node.right.op === "-")) ||
      node.right.type === "call"
    if (node.left.type === "number" && implicitRight)
      return { tex: `${left.tex}${groupParenIf(right, P.pow)}`, prec: P.mul }
    return { tex: `${parenIf(left, P.mul)} \\times ${parenIf(right, P.neg)}`, prec: P.mul }
  }
  const OPS: Record<string, string> = {
    "+": "+",
    "-": "-",
    mod: "\\bmod",
    "%": "\\bmod",
    "==": "=",
    "=": "=",
    "!=": "\\neq",
    "<=": "\\le",
    ">=": "\\ge",
    "<": "<",
    ">": ">",
  }
  const symbol = OPS[op]
  if (!symbol) throw new Error(`unsupported op ${op}`)
  const prec = op === "+" || op === "-" ? P.add : op === "mod" || op === "%" ? P.mul : P.cmp
  const left = astToLatex(node.left, ctx)
  const right = astToLatex(node.right, ctx)
  return {
    tex: `${parenIf(left, prec)} ${symbol} ${parenIf(right, prec + (["-", "mod", "%"].includes(op) ? 1 : 0))}`,
    prec,
  }
}

function callLatex(node: Extract<AstNode, { type: "call" }>, ctx: LatexCtx): Out {
  const name = node.name
  const lower = name.toLowerCase()
  const args = node.args
  const a = (i: number) => astToLatex(args[i], ctx)

  if (node.prime) return { tex: `${a(0).tex}${"'".repeat(node.prime)}(${a(1).tex})`, prec: P.atom }
  if (lower === "sqrt" && args.length === 1) return { tex: `\\sqrt{${a(0).tex}}`, prec: P.atom }
  if (lower === "cbrt" && args.length === 1) return { tex: `\\sqrt[3]{${a(0).tex}}`, prec: P.atom }
  if (lower === "nthroot" && args.length === 2) return { tex: `\\sqrt[${a(1).tex}]{${a(0).tex}}`, prec: P.atom }
  if (lower === "abs" && args.length === 1) return { tex: `\\left|${a(0).tex}\\right|`, prec: P.atom }
  if (lower === "norm" && args.length === 1) return { tex: `\\left\\|${a(0).tex}\\right\\|`, prec: P.atom }
  if (lower === "norm" && args.length === 2)
    return { tex: `\\left\\|${a(0).tex}\\right\\|_{${a(1).tex}}`, prec: P.atom }
  if (lower === "ncr" && args.length === 2) return { tex: `\\binom{${a(0).tex}}{${a(1).tex}}`, prec: P.atom }
  if (lower === "floor" && args.length === 1) return { tex: `\\left\\lfloor ${a(0).tex} \\right\\rfloor`, prec: P.atom }
  if (lower === "ceil" && args.length === 1) return { tex: `\\left\\lceil ${a(0).tex} \\right\\rceil`, prec: P.atom }

  // indexed sum / product
  if ((lower === "sum" || lower === "prod") && args.length === 4 && args[1].type === "identifier") {
    const sym = lower === "sum" ? "\\sum" : "\\prod"
    return {
      tex: `${sym}_{${a(1).tex}=${a(2).tex}}^{${a(3).tex}} ${groupParenIf(a(0), P.mul + 1)}`,
      prec: P.add,
    }
  }

  // integrals
  if (lower === "integrate") {
    if (args.length === 4 && args[1].type === "identifier")
      return { tex: `\\int_{${a(2).tex}}^{${a(3).tex}} ${a(0).tex} \\, d${a(1).tex}`, prec: P.mul }
    if (args.length === 3) {
      const f = args[0].type === "identifier" ? `${a(0).tex}(x)` : a(0).tex
      return { tex: `\\int_{${a(1).tex}}^{${a(2).tex}} ${f} \\, dx`, prec: P.mul }
    }
    if (args.length === 2 && args[1].type === "identifier")
      return { tex: `\\int ${a(0).tex} \\, d${a(1).tex}`, prec: P.mul }
  }

  // limit(expr, x, a, dir?)
  if (lower === "limit" && args.length >= 3 && args[1].type === "identifier") {
    let point = a(2).tex
    const pointNode = args[2]
    if (pointNode.type === "identifier" && /^(infinity|inf|∞)$/.test(pointNode.name)) point = "\\infty"
    if (
      pointNode.type === "unary" &&
      pointNode.op === "-" &&
      pointNode.expr.type === "identifier" &&
      /^(infinity|inf|∞)$/.test(pointNode.expr.name)
    )
      point = "-\\infty"
    let dir = ""
    if (args.length === 4 && args[3].type === "string") {
      const d = args[3].value
      if (d === "+" || d === "right") dir = "^{+}"
      else if (d === "-" || d === "left") dir = "^{-}"
    }
    return { tex: `\\lim_{${a(1).tex} \\to ${point}${dir}} ${a(0).tex}`, prec: P.mul }
  }

  // grad(expr, x, y) — nabla
  if (lower === "grad" && args.length >= 2) return { tex: `\\nabla \\left(${a(0).tex}\\right)`, prec: P.mul }

  // taylor(expr, x, center, order)
  if (lower === "taylor" && args.length >= 2)
    return { tex: `\\operatorname{taylor}\\left(${args.map((_, i) => a(i).tex).join(", ")}\\right)`, prec: P.mul }

  // derivatives
  if ((lower === "deriv" || lower === "diff") && args.length >= 2 && args[1].type === "identifier") {
    const body = `\\frac{d}{d${a(1).tex}}\\left(${a(0).tex}\\right)`
    if (args.length === 3) return { tex: `\\left.${body}\\right|_{${a(1).tex}=${a(2).tex}}`, prec: P.mul }
    return { tex: body, prec: P.mul }
  }

  // piecewise -> cases
  if (lower === "piecewise" && args.length >= 3) {
    const rows: string[] = []
    const pairs = Math.floor(args.length / 2)
    for (let k = 0; k < pairs; k++) rows.push(`${a(2 * k).tex} & \\text{if } ${a(2 * k + 1).tex}`)
    if (args.length % 2 === 1) rows.push(`${a(args.length - 1).tex} & \\text{otherwise}`)
    return { tex: `\\begin{cases} ${rows.join(" \\\\ ")} \\end{cases}`, prec: P.atom }
  }

  // solve("2x + 3 = 11") — typeset the equation itself
  if (lower === "solve" && args[0]?.type === "string") {
    const eqTex = equationLatex(args[0].value, ctx)
    if (eqTex) {
      const rest = args
        .slice(1)
        .map((x) => `, ${astToLatex(x, ctx).tex}`)
        .join("")
      return { tex: `\\operatorname{solve}\\left(${eqTex}${rest}\\right)`, prec: P.atom }
    }
  }

  const inside = args.map((x) => astToLatex(x, ctx).tex).join(", ")
  if (TEX_FUNCS.has(lower)) {
    const inverseTrig = { asin: "arcsin", acos: "arccos", atan: "arctan" }
    const operator = inverseTrig[lower as keyof typeof inverseTrig] ?? lower
    const needsStretch = /\\frac|\\sum|\\int|\\begin\{/.test(inside)
    return {
      tex: needsStretch ? `\\${operator}\\left(${inside}\\right)` : `\\${operator}(${inside})`,
      prec: P.atom,
    }
  }
  const fn = name.length === 1 ? name : `\\operatorname{${escapeLatexText(name)}}`
  return { tex: `${fn}(${inside})`, prec: P.atom }
}

/** `2x + 3 = 11` inside solve() — both sides via AST. */
function equationLatex(eq: string, ctx: LatexCtx): string | null {
  const sides = parseEquation(eq)
  if (!sides) return null
  try {
    const left = astToLatex(sides.lhs, ctx).tex
    const right = astToLatex(sides.rhs, ctx).tex
    return `${left} = ${right}`
  } catch {
    return null
  }
}

// --- toLatex: display strings, possibly multi-part --------------------------------

function segmentLatex(segment: string, ctx: LatexCtx): string {
  const trimmed = segment.trim()
  if (!trimmed) return ""
  // function definition: f(x) = body — typeset LHS plainly, RHS via AST
  const fnDef = trimmed.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?!=)\s*(.+)$/)
  const assign = !fnDef && trimmed.match(/^([a-zA-Z_]\w*)\s*=(?!=)\s*(.+)$/)
  const normalized = normalizeDisplay(trimmed, ctx)
  try {
    if (fnDef) {
      const params = normalizeDisplay(fnDef[2], { ...ctx, source: true })
        .split(",")
        .map((p) => texIdent(p.trim(), false))
        .join(", ")
      const rhs = astToLatex(parseExpression(normalizeDisplay(fnDef[3], ctx)), ctx).tex
      return `${texIdent(fnDef[1], false)}(${params}) = ${rhs}`
    }
    if (assign) {
      const rhs = astToLatex(parseExpression(normalizeDisplay(assign[2], ctx)), ctx).tex
      return `${texIdent(assign[1], false)} = ${rhs}`
    }
    return astToLatex(parseExpression(normalized), ctx).tex
  } catch {
    return fallbackLatex(trimmed, ctx)
  }
}

/** Last-resort text translation so toLatex never throws on prose fragments. */
function fallbackLatex(s: string, ctx: LatexCtx): string {
  let out = normalizeDisplay(s, ctx)
  out = out.replace(/(?<!\\)%/g, "\\%")
  out = out.replace(/\^(\((?:[^()]|\([^()]*\))*\)|[-]?[\p{L}\p{N}_.]+)/gu, (_, e: string) => {
    const inner = e.startsWith("(") ? e.slice(1, -1) : e
    return `^{${inner}}`
  })
  out = out.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (w) => {
    if (Object.hasOwn(GREEK, w)) return `\\${w}`
    if (TEX_FUNCS.has(w)) return `\\${w}`
    return w.length > 1 ? `\\mathrm{${w.replace(/_/g, "\\_")}}` : w
  })
  // Work rows can combine several equations and the quadratic formula.
  // Insert commands last so the identifier pass won't rewrite their names.
  return out
    .replace(/\s*\*\s*/g, " \\times ")
    .replace(/≈/g, "\\approx ")
    .replace(/±/g, "\\pm ")
    .replace(/√\(([^()]+)\)/g, "\\sqrt{$1}")
    .replace(/√(\\[a-zA-Z]+|[\da-zA-Z])/g, "\\sqrt{$1}")
    .replace(/\s+/g, " ")
    .trim()
}

/** Split on top-level ` or ` words (not inside brackets). */
function splitTopLevelOr(s: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (depth === 0 && s.startsWith(" or ", i)) {
      parts.push(s.slice(start, i))
      start = i + 4
      i += 3
    }
  }
  parts.push(s.slice(start))
  return parts
}

const SYSTEM_RE = /^[a-zA-Z_]\w*\s*=\s*[^,]+(?:,\s*[a-zA-Z_]\w*\s*=\s*[^,]+)+$/

/** One expression (as shown in a work step or notebook line) to LaTeX. */
export function toLatex(step: string): string {
  const ctx: LatexCtx = { comma: getNumberStyle().decimal === "," }
  const trimmed = step.trim()
  if (!trimmed) return ""
  // "x = 3 or x = 2" — words between solutions
  const orParts = splitTopLevelOr(trimmed)
  if (orParts.length > 1) return orParts.map((p) => segmentLatex(p, ctx)).join(" \\quad\\text{or}\\quad ")
  // system solutions: "x = 1, y = 2, z = 3"
  if (SYSTEM_RE.test(trimmed)) {
    const parts = trimmed.split(/,\s*(?=[a-zA-Z_]\w*\s*=)/)
    if (parts.length > 1) return parts.map((p) => segmentLatex(p, ctx)).join(",\\; ")
  }
  return segmentLatex(trimmed, ctx)
}

/** Typeset authored source without mistaking argument separators for groups. */
export function sourceToLatex(source: string): string {
  return segmentLatex(source, { comma: getNumberStyle().decimal === ",", source: true })
}

/** Convert a single notebook math line (and optional evaluated result) to LaTeX. */
export function lineToLatex(line: string, outcome?: LineOutcome): string {
  const arrow = answerArrowIndex(line)
  const raw = (arrow === -1 ? line : line.slice(0, arrow)).trim()
  const expr = sourceToLatex(raw)
  if (arrow !== -1 && outcome?.result && outcome.result.type !== "error") {
    const { value, precision, notice, solved } = formatAnswerDetails(raw, outcome.result, { complete: true })
    const relation = precision === "unqualified" ? "=" : "\\approx"
    const qualifier = notice ? ` \\quad\\text{${escapeLatexText(notice)}}` : ""
    if (solved) {
      // solve(…) ⇒ x = −2, x = 2: the solution, as written on paper.
      const roots = solved.roots.map(
        (root) => `${toLatex(solved.name)} ${root.rounded ? "\\approx" : "="} ${toLatex(root.text)}`,
      )
      return `${expr} \\;\\Rightarrow\\; ${roots.join(",\\quad ")}${qualifier}`
    }
    const answer = Array.isArray(outcome.result.value)
      ? sourceToLatex(formatValueForCopy(outcome.result.value, outcome.result.exactIntegers))
      : toLatex(value)
    return `${expr} ${relation} ${answer}${qualifier}`
  }
  return expr
}

/** A whole worked answer as an aligned block. */
export function workToLatex(work: Work): string {
  if (work.equations) {
    const rows = work.steps.map((step, i) => {
      const note = work.notes?.[i]
      return `  & ${toLatex(step)}${note ? ` && \\text{${escapeLatexText(note)}}` : ""}`
    })
    return `\\begin{aligned}\n${rows.join(" \\\\\n")}\n\\end{aligned}`
  }
  const lines = work.steps.map((step, i) => {
    const lhs = i === 0 ? (work.label ? toLatex(work.label) : "") : ""
    const relation = work.approximate && i === work.steps.length - 1 ? "\\approx" : "="
    return `${lhs} &${relation} ${toLatex(step)}`
  })
  if (!work.label) lines[0] = lines[0].replace(/^ &= /, "& ")
  return `\\begin{aligned}\n${lines.map((l) => `  ${l.trim()}`).join(" \\\\\n")}\n\\end{aligned}`
}

/** `-> centered <-` and `-> right ->` lines keep their alignment in LaTeX. */
function aligned(latex: string, align: Align): string {
  if (align === "center") return `\\begin{center}\n${latex}\n\\end{center}`
  if (align === "right") return `\\begin{flushright}\n${latex}\n\\end{flushright}`
  return latex
}

/** Inline markdown inside one prose segment (no math spans) -> LaTeX text. */
function proseToLatex(segment: string): string {
  let out = ""
  let rest = segment
  while (rest.length) {
    const bold = rest.match(/\*\*([^*]+)\*\*/)
    const italic = rest.match(/\*([^*\n]+)\*/)
    const code = rest.match(/`([^`]+)`/)
    const candidates = [
      bold && { m: bold, wrap: (s: string) => `\\textbf{${escapeLatexText(s)}}` },
      italic && { m: italic, wrap: (s: string) => `\\textit{${escapeLatexText(s)}}` },
      code && { m: code, wrap: (s: string) => `\\texttt{${escapeLatexText(s)}}` },
    ].filter(Boolean) as { m: RegExpMatchArray; wrap: (s: string) => string }[]
    if (!candidates.length) {
      out += escapeLatexText(rest)
      break
    }
    candidates.sort((a, b) => (a.m.index ?? 0) - (b.m.index ?? 0))
    const first = candidates[0]
    out += escapeLatexText(rest.slice(0, first.m.index))
    out += first.wrap(first.m[1])
    rest = rest.slice((first.m.index ?? 0) + first.m[0].length)
  }
  return out
}

/** Inline markdown + $...$ math inside a prose note -> LaTeX text. */
function noteToLatex(text: string): string {
  // splitInlineMath never treats currency ($5, $12.50) as math, so amounts survive as prose.
  return splitInlineMath(text)
    .map((part) => (part.kind === "math" ? `$${sourceToLatex(part.text)}$` : proseToLatex(part.text)))
    .join("")
}

/** Convert a full notebook into a clean, standalone LaTeX document (.tex). */
export function notebookToLatex(title: string, text: string, outcomes: LineOutcome[]): string {
  const rawLines = text.split("\n")
  const fences = findFences(rawLines)
  const fenceByStart = new Map(fences.map((f) => [f.start, f]))
  const fencedIndexes = new Set<number>()
  for (const f of fences) for (let i = f.start; i <= f.end; i++) fencedIndexes.add(i)
  const body: string[] = []
  let mathBuffer: string[] = []

  const flushMath = () => {
    if (!mathBuffer.length) return
    if (mathBuffer.length === 1) {
      body.push(`\\[\n  ${mathBuffer[0]}\n\\]`)
    } else {
      body.push(
        `\\begin{align*}\n${mathBuffer.map((l) => `  ${l.replace(/ = /, " &= ")}`).join(" \\\\\n")}\n\\end{align*}`,
      )
    }
    mathBuffer = []
  }

  rawLines.forEach((line, i) => {
    const fence = fenceByStart.get(i)
    if (fence) {
      flushMath()
      const lang = line.match(/```\s*(\w+)/)?.[1] || "mermaid"
      body.push(
        `% Diagram (${lang}) omitted in LaTeX export\n\\begin{center}\\fbox{\\textit{[Diagram omitted — see MathPad notebook]}}\\end{center}`,
      )
      return
    }
    if (fencedIndexes.has(i)) return
    const image = parseImageLine(line)
    if (image) {
      flushMath()
      const safeCommentAlt = (image.alt || "untitled").replace(/[\r\n]+/g, " ")
      const safeCommentSrc = image.src.replace(/[\r\n]+/g, "")
      body.push(
        `% Image: ${safeCommentAlt} (${safeCommentSrc})\n\\begin{figure}[h]\\centering\\fbox{\\textit{[Image: ${escapeLatexText(image.alt || "Untitled image")}]}}${image.alt ? `\\caption{${escapeLatexText(image.alt)}}` : ""}\\end{figure}`,
      )
      return
    }
    if (isPictureLine(line)) {
      flushMath()
      return
    }
    const kind = lineKind(line)
    if (kind === "blank") {
      flushMath()
      return
    }
    if (kind === "heading" || kind === "subheading") {
      flushMath()
      const { text, align } = withoutAlignment(line.trim())
      const name = escapeLatexText(plainText(text.replace(/^#{1,2}\s+/, "")))
      body.push(aligned(`\\${kind === "heading" ? "section" : "subsection"}*{${name}}`, align))
      return
    }
    if (kind === "note") {
      flushMath()
      const { text, align } = withoutAlignment(line.trim())
      const clean = text.replace(/^\/\/\s*/, "")
      if (clean) body.push(aligned(noteToLatex(clean), align))
      return
    }
    mathBuffer.push(lineToLatex(line, outcomes[i]))
  })
  flushMath()

  const safeTitle = title.replace(/[\r\n]+/g, " ")
  return [
    "\\documentclass[11pt]{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{amsmath,amssymb}",
    "\\usepackage[margin=1in]{geometry}",
    "",
    `% Exported from MathPad — ${safeTitle}`,
    "\\begin{document}",
    "",
    body.join("\n\n"),
    "",
    "\\end{document}",
    "",
  ].join("\n")
}
