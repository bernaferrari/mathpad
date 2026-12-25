/**
 * Step-by-step solving, written the way a teacher would on the board.
 *
 * Coefficients are derived from syntax using the solver's polynomial module.
 * Final roots come from the common solver, so displayed work cannot choose
 * a different numeric algorithm from the answer.
 */
import { parseEquation, type AstNode } from "../math/parse"
import { MATH_CONSTANTS } from "../math/units"
import type { EvaluationResult } from "../math/types"
import { findEquationSign } from "../math/source"
import { tokenize } from "../math/parser"
import { exactQuadraticDiscriminant, polynomialCoefficients } from "../math/polynomial"
import { formatDecimal, localizeNumberText } from "./locale"
import { formatAnswerDetails, formatNumber } from "./format"
import { prettyMath } from "./math-text"

export interface SolveWork {
  steps: string[]
  /** Short notes shown beside steps (same index), e.g. "subtract 3". */
  notes: (string | undefined)[]
}

const RESERVED = new Set([
  "pi",
  "e",
  "tau",
  "phi",
  "i",
  "solve",
  "sqrt",
  "sin",
  "cos",
  "tan",
  "log",
  "ln",
  "exp",
  "abs",
])

function num(n: number) {
  if (n === 0) return "0"
  return Number.isInteger(n) && Math.abs(n) < 1e21 ? formatDecimal(n, 0) : formatNumber(n)
}

/** `a·x` as written: 2x, −x, x, 0.5x */
function term(a: number, v: string) {
  if (a === 1) return v
  if (a === -1) return `−${v}`
  return `${num(a)}${v}`
}

function pretty(source: string) {
  return prettyMath(source)
    .replace(/\^2(?![\d.])/g, "²")
    .replace(/\^3(?![\d.])/g, "³")
    .replace(/\s*=\s*/g, " = ")
}

function findVariable(eq: string, scope: Record<string, unknown>): string | null {
  try {
    const tokens = tokenize(eq)
    const names = new Set(
      tokens
        .filter((token, i) => token.type === "identifier" && tokens[i + 1]?.type !== "lparen")
        .map((token) => token.value!),
    )
    if (names.has("x")) return "x"
    const unknowns = [...names].filter((name) => !RESERVED.has(name) && !Object.hasOwn(scope, name))
    return unknowns.length === 1 ? unknowns[0] : null
  } catch {
    return null
  }
}

const clean = (n: number) => (Number.isSafeInteger(n) ? n : Number(n.toPrecision(12)))

/** Use the worker's root count and isolating intervals, never resample on the UI thread. */
function explainNonlinear(equation: string, variable: string, result: EvaluationResult): SolveWork | null {
  const { isolation, method, notice } = result
  const solved = formatAnswerDetails(`solve(${JSON.stringify(equation)}, ${variable})`, result).solved
  if (!solved || !["array", "number"].includes(result.type)) return null
  const steps = [pretty(equation)]
  const notes: SolveWork["notes"] = [undefined]
  const push = (step: string, note: string) => {
    steps.push(step)
    notes.push(note)
  }
  const sign = findEquationSign(equation)
  const left = equation.slice(0, sign).trim(),
    right = equation.slice(sign + 1).trim()
  const power = left.match(/^([a-zA-Z_]\w*)\s*\^\s*([3-9]|1[0-2])(?:\s*-\s*(\d+(?:\.\d+)?))?$/)
  if (isolation && power?.[1] === variable && (!power[3] || right === "0")) {
    const degree = Number(power[2])
    const value = power[3] ?? right
    if (power[3]) push(pretty(`${variable}^${degree} = ${value}`), `Add ${value} to both sides`)
    const root = degree === 3 ? `cbrt(${value})` : `(${value})^(1/${degree})`
    push(
      prettyMath(`${variable} = ${degree % 2 === 0 && isolation.count > 1 ? "±" : ""}${root}`),
      degree === 3 ? "Take the cube root of both sides" : `Take the real roots of degree ${degree}`,
    )
  } else if (right !== "0") {
    push(pretty(`(${left}) - (${right}) = 0`), "Subtract the right side from both sides")
  }
  if (isolation) {
    const n = isolation.count
    notes[0] = `Sturm’s theorem counts ${n} distinct real ${n === 1 ? "root" : "roots"}`
    const show = (value: number) => localizeNumberText(String(value))
    for (const [lo, hi] of isolation.intervals)
      push(`${show(lo)} < ${variable} ≤ ${show(hi)}`, "One distinct root in this interval")
  }
  const answer = solved.roots
    .map(({ text, rounded }) => `${variable} ${rounded || method === "numerical-search" ? "≈" : "="} ${text}`)
    .join(" or ")
  const selected = isolation && isolation.count > solved.roots.length
  push(
    answer,
    selected
      ? "Choose the root nearest the guess"
      : isolation
        ? "Narrow each interval and check the roots"
        : (notice ?? (method ? "Search for zeros numerically" : "Solve for the unknown")),
  )
  return { steps, notes }
}

export function explainSolve(
  equation: string,
  scope: Record<string, unknown> = {},
  target?: string,
  solvedResult?: EvaluationResult,
): SolveWork | null {
  const sides = parseEquation(equation)
  if (!sides) return null
  const { lhs, rhs } = sides
  const v = target ?? solvedResult?.isolation?.variable ?? findVariable(equation, scope)
  if (!v) return null

  const coefficients = (expr: AstNode) =>
    polynomialCoefficients(expr, v, (node) => {
      if (node.type === "number") return node.value
      if (node.type !== "identifier") return null
      const value = Object.hasOwn(scope, node.name)
        ? scope[node.name]
        : (MATH_CONSTANTS[node.name] ?? MATH_CONSTANTS[node.name.toLowerCase()])
      return typeof value === "number" ? value : null
    })
  let l: number[] | null, r: number[] | null
  try {
    l = coefficients(lhs)
    r = coefficients(rhs)
  } catch {
    return null
  }
  if (!l || !r) return solvedResult ? explainNonlinear(equation, v, solvedResult) : null
  let c = (l[0] ?? 0) - (r[0] ?? 0)
  let b = (l[1] ?? 0) - (r[1] ?? 0)
  let a = (l[2] ?? 0) - (r[2] ?? 0)

  if (![a, b, c].every(Number.isFinite)) return null
  const coefficientScale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c))
  const normalize = a !== 0 && (coefficientScale > 1e100 || coefficientScale < 1e-100)
  if (normalize) {
    const original = [a, b, c]
    a /= coefficientScale
    b /= coefficientScale
    c /= coefficientScale
    if ([a, b, c].some((value, i) => value === 0 && original[i] !== 0)) return null
  }
  const original = pretty(equation)
  const steps: string[] = [original]
  const notes: (string | undefined)[] = [undefined]
  const push = (s: string, note?: string) => {
    if (s !== steps[steps.length - 1]) {
      steps.push(s)
      notes.push(note)
    }
  }

  // The notebook passes solve()'s own answer so displayed work can never
  // disagree with it; standalone, the same roots come straight from the
  // coefficients (Citardauq's stable form of the quadratic formula).
  const finalRoots = (): number[] | null => {
    if (solvedResult) {
      if (solvedResult.type === "error") return null
      const roots = Array.isArray(solvedResult.value) ? solvedResult.value : [solvedResult.value]
      if (!roots.every((x) => typeof x === "number")) return null
      return [...(roots as number[])].sort((p, q) => p - q)
    }
    if (a === 0) {
      if (b === 0) return null
      return [clean(-c / b)]
    }
    const disc = b * b - 4 * a * c
    if (disc < 0) return null
    const root = Math.sqrt(disc)
    const q = -(b + (b < 0 ? -1 : 1) * root) / 2
    if (q === 0) return [clean(-b / (2 * a))]
    return [clean(q / a), clean(c / q)].sort((p, q) => p - q)
  }

  const rootLine = (roots: number[]) => {
    const shown = solvedResult && formatAnswerDetails(`solve(${JSON.stringify(equation)}, ${v})`, solvedResult).solved
    if (shown) return shown.roots.map((r) => `${v} ${r.rounded ? "≈" : "="} ${r.text}`).join(" or ")
    return [...new Set(roots)].map((x) => `${v} = ${num(x)}`).join(" or ")
  }

  if (a === 0) {
    if (b === 0) return null
    // Linear: collect x on the left, numbers on the right.
    const bL = l[0] ?? 0,
      bR = r[0] ?? 0,
      aR = r[1] ?? 0
    const k = b
    const rhsValue = -c
    if (bL !== 0 || aR !== 0) {
      const moved = bL === 0 ? num(bR) : `${num(bR)} ${bL > 0 ? "−" : "+"} ${num(Math.abs(bL))}`
      push(`${term(k, v)} = ${moved}`, bL > 0 ? `subtract ${num(bL)}` : bL < 0 ? `add ${num(-bL)}` : `collect ${v}`)
    }
    push(`${term(k, v)} = ${num(rhsValue)}`)
    if (k !== 1) push(`${v} = ${num(rhsValue)} ÷ ${num(k)}`, `divide by ${num(k)}`)
    const roots = finalRoots()
    if (!roots || roots.length !== 1 || typeof roots[0] !== "number") return null
    push(rootLine(roots))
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
  push(`${standard} = 0`, normalize ? `divide both sides by ${num(coefficientScale)}` : "standard form")
  push(`a = ${num(a)}, b = ${num(b)}, c = ${num(c)}`)
  let disc = b * b - 4 * a * c
  if (Math.abs(disc) <= 8 * Number.EPSILON * (b * b + Math.abs(4 * a * c))) {
    const exact = exactQuadraticDiscriminant(lhs, rhs, v, normalize ? coefficientScale : 1)
    // Rounded working can only show this case if the literals give a repeated root.
    if (exact !== 0) return null
    disc = 0
  }
  const sq = (n: number) => (n < 0 ? `(${num(n)})²` : `${num(n)}²`)
  push(`Δ = b² − 4ac = ${sq(b)} − 4 × ${num(a)} × ${c < 0 ? `(${num(c)})` : num(c)} = ${num(disc)}`, "discriminant")
  if (disc < 0) {
    push("Δ < 0, so there are no real solutions")
    if (solvedResult && Array.isArray(solvedResult.value)) {
      push(`${v} = (${num(-b)} ± i√(${num(-disc)})) ÷ ${num(2 * a)}`, "Use i² = −1")
      push(rootLine([]), "Complex solutions")
    }
    return { steps, notes }
  }
  const root = Math.sqrt(disc)
  const radical = Number.isSafeInteger(root) && root * root === disc ? num(root) : `√(${num(disc)})`
  push(`${v} = (−b ± √Δ) ÷ (2a) = (${num(-b)} ± ${radical}) ÷ ${num(2 * a)}`, "quadratic formula")
  // Smallest first, matching the order solve() returns its answer in.
  const roots = finalRoots()
  if (!roots) return null
  push(rootLine(roots))
  return { steps, notes }
}
