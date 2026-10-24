/**
 * Step-by-step solving, written the way a teacher would on the board.
 *
 * Coefficients are read off by *evaluating* each side with the engine
 * (f(0), f(1), f(−1)) rather than by parsing algebra, so anything the
 * engine understands works — `2(x + 1) = 8`, `x/2 + a = 7` with `a` defined.
 * The result is verified at extra points before any step is shown.
 */
import { evaluateExpression } from "@/lib/calculator"
import { formatNumber } from "./format"
import { greekify } from "./greek"

export interface SolveWork {
  steps: string[]
  /** Short notes shown beside steps (same index), e.g. "subtract 3". */
  notes: (string | undefined)[]
}

const RESERVED = new Set(["pi", "e", "tau", "phi", "i", "solve", "sqrt", "sin", "cos", "tan", "log", "ln", "exp", "abs"])

function num(n: number) {
  return formatNumber(n)
}

/** `a·x` as written: 2x, −x, x, 0.5x */
function term(a: number, v: string) {
  if (a === 1) return v
  if (a === -1) return `−${v}`
  return `${num(a)}${v}`
}

function pretty(s: string) {
  return greekify(s)
    .replace(/\^2(?![\d.])/g, "²")
    .replace(/\^3(?![\d.])/g, "³")
    .replace(/\s*\*\s*/g, " × ")
    .replace(/\s*\/\s*/g, " ÷ ")
    .replace(/\s*([+\-=])\s*/g, " $1 ")
    .replace(/-/g, "−")
    .replace(/\s+/g, " ")
    .trim()
}

function findVariable(eq: string, scope: Record<string, unknown>): string | null {
  const names = new Set(
    [...eq.matchAll(/\b[a-zA-Z_]\w*\b(?!\s*\()/g)]
      .map((m) => m[0])
      .filter((n) => !RESERVED.has(n) && scope[n] === undefined),
  )
  return names.size === 1 ? [...names][0] : null
}

function side(expr: string, v: string, scope: Record<string, unknown>) {
  return (x: number) => {
    const r = evaluateExpression(expr, { ...scope, [v]: x })
    return typeof r.value === "number" ? r.value : NaN
  }
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
const clean = (n: number) => (Math.abs(n) < 1e-12 ? 0 : Number(n.toPrecision(12)))

export function explainSolve(equation: string, scope: Record<string, unknown> = {}): SolveWork | null {
  const parts = equation.split("=")
  if (parts.length !== 2) return null
  const [lhs, rhs] = parts.map((p) => p.trim().replace(/(\d)([a-zA-Z_])/g, "$1*$2"))
  const v = findVariable(`${lhs} ${rhs}`, scope)
  if (!v) return null
  const L = side(lhs, v, scope)
  const R = side(rhs, v, scope)
  const f = (x: number) => L(x) - R(x)
  if ([0, 1, -1, 2, 3].some((x) => !Number.isFinite(f(x)))) return null

  const c = clean(f(0))
  const b = clean((f(1) - f(-1)) / 2)
  const a = clean((f(1) + f(-1)) / 2 - f(0))
  // Is it really (at most) quadratic? Check at points not used above.
  if (!close(f(2), 4 * a + 2 * b + c) || !close(f(3), 9 * a + 3 * b + c)) return null

  const original = pretty(equation)
  const steps: string[] = [original]
  const notes: (string | undefined)[] = [undefined]
  const push = (s: string, note?: string) => {
    if (s !== steps[steps.length - 1]) {
      steps.push(s)
      notes.push(note)
    }
  }

  if (a === 0) {
    if (b === 0) return null
    // Linear: collect x on the left, numbers on the right.
    const aL = clean(L(1) - L(0))
    const bL = clean(L(0))
    const aR = clean(R(1) - R(0))
    const bR = clean(R(0))
    const k = clean(aL - aR)
    const rhsValue = clean(bR - bL)
    if (bL !== 0 || aR !== 0) {
      const moved = bL === 0 ? num(bR) : `${num(bR)} ${bL > 0 ? "−" : "+"} ${num(Math.abs(bL))}`
      push(`${term(k, v)} = ${moved}`, bL > 0 ? `subtract ${num(bL)}` : bL < 0 ? `add ${num(-bL)}` : `collect ${v}`)
    }
    push(`${term(k, v)} = ${num(rhsValue)}`)
    if (k !== 1) push(`${v} = ${num(rhsValue)} ÷ ${num(k)}`, `divide by ${num(k)}`)
    push(`${v} = ${num(clean(rhsValue / k))}`)
    return { steps, notes }
  }

  // Quadratic: standard form, discriminant, formula.
  const standard = [
    term(a, `${v}²`),
    b === 0 ? "" : `${b > 0 ? "+" : "−"} ${term(Math.abs(b), v)}`,
    c === 0 ? "" : `${c > 0 ? "+" : "−"} ${num(Math.abs(c))}`,
  ]
    .filter(Boolean)
    .join(" ")
  push(`${standard} = 0`, "standard form")
  push(`a = ${num(a)}, b = ${num(b)}, c = ${num(c)}`)
  const disc = clean(b * b - 4 * a * c)
  const sq = (n: number) => (n < 0 ? `(${num(n)})²` : `${num(n)}²`)
  push(`Δ = b² − 4ac = ${sq(b)} − 4 × ${num(a)} × ${c < 0 ? `(${num(c)})` : num(c)} = ${num(disc)}`, "discriminant")
  if (disc < 0) {
    push("Δ < 0, so there are no real solutions")
    return { steps, notes }
  }
  const root = Math.sqrt(disc)
  push(`${v} = (−b ± √Δ) ÷ 2a = (${num(-b)} ± ${num(clean(root))}) ÷ ${num(2 * a)}`, "quadratic formula")
  // Smallest first, matching the order solve() returns its answer in.
  const [x1, x2] = [clean((-b - root) / (2 * a)), clean((-b + root) / (2 * a))].sort((p, q) => p - q)
  push(x1 === x2 ? `${v} = ${num(x1)}` : `${v} = ${num(x1)} or ${v} = ${num(x2)}`)
  return { steps, notes }
}
