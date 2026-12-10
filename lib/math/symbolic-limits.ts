// Taylor series and limits.

import type { AstNode } from "./parser"
import { literalPolynomialCoefficients } from "./polynomial"

import { type SymbolicStep, differentiateAst, fmt } from "./symbolic-calculus"
import { assertSymbolicSize, bin, formatNumber, ident, isNum, num, sameAst, simplifyAst, un } from "./symbolic-core"
import { dedupeSteps } from "./symbolic-solve"

// --- taylorAst ----------------------------------------------------------------

const FACTORIAL = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600]

/** Snap x to a simple rational p/q with small denominator, or null. */
function snapRational(x: number): { p: number; q: number } | null {
  if (!Number.isFinite(x)) return null
  const tolerance = 8 * Number.EPSILON * Math.min(Math.abs(x), 1)
  const ri = Math.round(x)
  if (Math.abs(x - ri) <= tolerance) return { p: ri, q: 1 }
  for (let q = 2; q <= 720; q++) {
    const p = Math.round(x * q)
    if (Math.abs(x - p / q) <= tolerance && Math.abs(p) < 1e9) return { p, q }
  }
  return null
}

export function taylorAst(
  node: AstNode,
  variable: string,
  center: number,
  order: number,
  evalAtCenter: (ast: AstNode) => number,
): { result: AstNode; steps: SymbolicStep[] } {
  if (!Number.isFinite(center)) throw new Error("taylor center must be a finite number")
  if (!Number.isInteger(order) || order < 0 || order > 12)
    throw new Error("taylor order must be an integer between 0 and 12")
  const x = ident(variable)
  const shifted = center === 0 ? x : bin("-", x, num(center))
  const steps: SymbolicStep[] = []
  let cur: AstNode = node
  // Signed terms assembled without constant folding, so coefficients stay exact
  // fractions: x - x^3 / 6 + x^5 / 120.
  const signed: { sign: 1 | -1; ast: AstNode }[] = []
  for (let k = 0; k <= order; k++) {
    const val = evalAtCenter(cur)
    if (!Number.isFinite(val)) throw new Error(`taylor: the ${k}th derivative isn't finite at the center`)
    const coefVal = val / FACTORIAL[k]
    if (coefVal !== 0) {
      const snapped = snapRational(coefVal)
      const p = snapped ? snapped.p : 0
      const q = snapped ? snapped.q : 0
      const sign: 1 | -1 = coefVal < 0 ? -1 : 1
      const power = k === 0 ? null : k === 1 ? shifted : bin("^", shifted, num(k))
      let absTerm: AstNode
      if (snapped) {
        const absP = Math.abs(p)
        if (power === null) absTerm = q === 1 ? num(absP) : bin("/", num(absP), num(q))
        else if (q === 1) absTerm = absP === 1 ? power : bin("*", num(absP), power)
        else absTerm = absP === 1 ? bin("/", power, num(q)) : bin("/", bin("*", num(absP), power), num(q))
      } else {
        const coefNode = num(Number(Math.abs(coefVal).toPrecision(12)))
        absTerm = power === null ? coefNode : isNum(coefNode, 1) ? power : bin("*", coefNode, power)
      }
      signed.push({ sign, ast: absTerm })
      const derivLabel = k === 0 ? `f(${fmtNum(center)})` : `f^(${k})(${fmtNum(center)}) / ${k}!`
      steps.push({ expr: (sign < 0 ? "-" : "") + fmt(absTerm), note: `${derivLabel} term` })
    }
    if (k < order) {
      cur = differentiateAst(cur, variable)
      assertSymbolicSize(cur, "taylor")
    }
  }
  let result: AstNode
  if (!signed.length) result = num(0)
  else {
    result = signed[0].sign < 0 ? un("-", signed[0].ast) : signed[0].ast
    for (let i = 1; i < signed.length; i++) result = bin(signed[i].sign < 0 ? "-" : "+", result, signed[i].ast)
  }
  steps.push({ expr: fmt(result), note: "Taylor polynomial" })
  return { result, steps: dedupeSteps(steps) }
}

const fmtNum = (n: number) => formatNumber(n)

// --- limitSymbolic --------------------------------------------------------------

// A known coefficient gives f(x) ~ coefficient * |x|^degree. A null
// coefficient gives only an upper bound O(|x|^degree), e.g. for sin(x).
interface Growth {
  degree: number
  coefficient: number | null
}

function growthAtInfinity(
  node: AstNode,
  variable: string,
  sign: number,
  evalNumeric: (ast: AstNode, x: number) => number,
): Growth | null {
  const growthOf = (part: AstNode) => growthAtInfinity(part, variable, sign, evalNumeric)
  const constant = (coefficient: number): Growth => ({ degree: 0, coefficient })
  const polynomial = literalPolynomialCoefficients(node, variable, 32)
  if (polynomial) {
    const degree = polynomial.length - 1
    return { degree, coefficient: polynomial[degree] * sign ** degree }
  }
  if (node.type === "number") return constant(node.value)
  if (node.type === "identifier") {
    if (node.name === variable) return { degree: 1, coefficient: sign }
    const value = safeEval(evalNumeric, node, 0)
    return Number.isFinite(value) ? constant(value) : null
  }
  if (node.type === "unary" && (node.op === "-" || node.op === "+")) {
    const inner = growthOf(node.expr)
    return (
      inner && {
        degree: inner.degree,
        coefficient: inner.coefficient === null ? null : inner.coefficient * (node.op === "-" ? -1 : 1),
      }
    )
  }
  if (node.type === "call" && node.args.length === 1) {
    const argument = growthOf(node.args[0])
    if (!argument) return null
    const { degree, coefficient } = argument
    if (node.name === "sin" || node.name === "cos") {
      if (degree < 0) return node.name === "sin" ? argument : constant(1)
      const angle = degree === 0 ? coefficient : null
      return angle === null
        ? { degree: 0, coefficient: null }
        : constant(node.name === "sin" ? Math.sin(angle) : Math.cos(angle))
    }
    if (coefficient === null) return null
    if (node.name === "sqrt" && coefficient > 0) return { degree: degree / 2, coefficient: Math.sqrt(coefficient) }
    if (node.name === "abs") return { degree, coefficient: Math.abs(coefficient) }
    if (node.name === "atan") {
      if (degree > 0 && coefficient !== 0) return constant((Math.sign(coefficient) * Math.PI) / 2)
      return degree < 0 ? argument : constant(Math.atan(coefficient))
    }
    if (node.name === "exp") {
      if (degree < 0) return constant(1)
      if (degree > 0 && coefficient < 0) return { degree: -Infinity, coefficient: null }
      if (degree === 0 && Number.isFinite(Math.exp(coefficient)) && Math.exp(coefficient) > 0)
        return constant(Math.exp(coefficient))
    }
    return null
  }
  if (node.type !== "binary") return null
  // exp(g) outgrows every fixed power if g grows like a positive power.
  if (node.op === "/" && node.right.type === "call" && node.right.name === "exp" && node.right.args.length === 1) {
    const exponent = growthOf(node.right.args[0])
    if (
      exponent &&
      exponent.degree > 0 &&
      exponent.coefficient !== null &&
      exponent.coefficient > 0 &&
      growthOf(node.left)
    )
      return { degree: -Infinity, coefficient: null }
  }
  const right = growthOf(node.right)
  if (!right) return null
  // log of a positive power grows more slowly than any positive power.
  if (
    node.op === "/" &&
    right.degree > 0 &&
    right.coefficient &&
    node.left.type === "call" &&
    ["ln", "log"].includes(node.left.name) &&
    node.left.args.length === 1
  ) {
    const argument = growthOf(node.left.args[0])
    if (argument && argument.coefficient !== null && argument.coefficient > 0 && Number.isFinite(argument.degree))
      return { degree: -right.degree / 2, coefficient: null }
  }
  const left = growthOf(node.left)
  if (!left) return null
  const a = left.coefficient,
    b = right.coefficient
  if (node.op === "+" || node.op === "-") {
    const signedB = b === null ? null : node.op === "-" ? -b : b
    if (left.degree > right.degree) return left
    if (right.degree > left.degree) return { degree: right.degree, coefficient: signedB }
    // Without an exact polynomial, cancellation can leave floating-point noise
    // whose sign and magnitude cannot establish a leading term.
    if (
      a === null ||
      signedB === null ||
      Math.abs(a + signedB) <= 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(signedB))
    )
      return { degree: left.degree, coefficient: null }
    return { degree: left.degree, coefficient: a + signedB }
  }
  if (node.op === "*" || node.op === "/") {
    if (node.op === "/" && (b === null || b === 0)) return null
    const degree = node.op === "*" ? left.degree + right.degree : left.degree - right.degree
    if (a === null || b === null) return { degree, coefficient: null }
    const coefficient = node.op === "*" ? a * b : a / b
    return Number.isFinite(coefficient) && (coefficient !== 0 || a === 0 || b === 0) ? { degree, coefficient } : null
  }
  if (node.op === "^") {
    const exponent = isNum(node.right)
      ? node.right.value
      : node.right.type === "unary" && node.right.op === "-" && isNum(node.right.expr)
        ? -node.right.expr.value
        : null
    if (exponent === null || exponent === 0 || (!Number.isInteger(exponent) && (a === null || a <= 0))) return null
    if (exponent < 0 && (a === null || a === 0)) return null
    const degree = left.degree * exponent
    if (a === null) return { degree, coefficient: null }
    const coefficient = a ** exponent
    return Number.isFinite(coefficient) && (coefficient !== 0 || a === 0) ? { degree, coefficient } : null
  }
  return null
}

export function limitSymbolic(
  node: AstNode,
  variable: string,
  point: number | "infinity" | "-infinity",
  dir: "+" | "-" | null,
  evalNumeric: (ast: AstNode, x: number) => number,
): { value: number | string; steps: SymbolicStep[] } {
  const steps: SymbolicStep[] = [{ expr: `lim ${fmt(node)} as ${variable} → ${point}`, note: "Evaluate the limit" }]

  if (point === "infinity" || point === "-infinity") {
    const sign = point === "infinity" ? 1 : -1
    const growthOf = (part: AstNode) => growthAtInfinity(part, variable, sign, evalNumeric)
    // Rationalize a difference of leading terms before taking their orders.
    let expression = node
    if (
      node.type === "binary" &&
      node.op === "-" &&
      node.left.type === "call" &&
      node.left.name === "sqrt" &&
      node.left.args.length === 1
    ) {
      const numerator = bin("-", node.left.args[0], bin("*", node.right, node.right))
      const conjugate = bin("+", node.left, node.right)
      if (growthOf(conjugate)?.coefficient) expression = bin("/", numerator, conjugate)
    }
    const growth = growthOf(expression)
    if (growth && (growth.degree < 0 || (growth.coefficient !== null && Number.isFinite(growth.coefficient)))) {
      const coefficient = growth.coefficient ?? 0
      const value =
        growth.degree < 0
          ? 0
          : growth.degree === 0
            ? coefficient
            : coefficient > 0
              ? "∞"
              : coefficient < 0
                ? "-∞"
                : null
      if (value !== null) {
        steps.push({ expr: String(value), note: "Compare the leading powers at infinity" })
        return { value, steps }
      }
    }
    if (node.type === "call" && ["ln", "log", "exp"].includes(node.name) && node.args.length === 1) {
      const argument = growthOf(node.args[0])
      if (argument && argument.degree > 0 && argument.coefficient) {
        const value = argument.coefficient > 0 ? "∞" : node.name === "exp" ? 0 : null
        if (value !== null) {
          steps.push({ expr: String(value), note: "Apply the function limit to its argument" })
          return { value, steps }
        }
      }
    }
    throw new Error(`Couldn't evaluate the limit at ${point}`)
  }

  // Extrapolate three geometrically spaced samples before treating their trend
  // as evidence for a value. Falling error alone also occurs at a jump.
  const extrapolate = (samples: number[]) => {
    const [a, b, c] = samples
    if (![a, b, c].every(Number.isFinite)) return null
    const first = b - a,
      last = c - b
    if (last === 0) return c
    const ratio = last / first
    if (!Number.isFinite(ratio) || Math.abs(ratio) >= 0.8) return null
    return c + (last * ratio) / (1 - ratio)
  }

  const approaches = (expr: AstNode, target: number, side: number) => {
    const scale = Math.max(1, Math.abs(point))
    const samples = [1e-7, 1e-9, 1e-11, 1e-13].map((h) => safeEval(evalNumeric, expr, point + side * scale * h))
    const estimate = extrapolate(samples.slice(1))
    const previous = extrapolate(samples.slice(0, 3))
    if (estimate === null || previous === null) return false
    // Scale by the nearby values at a zero so small nonzero jumps remain visible.
    const tolerance = 1e-7 * Math.max(Math.abs(target), Math.abs(estimate), Math.abs(samples[2] - samples[3]))
    return Math.abs(target - estimate) <= tolerance && Math.abs(previous - estimate) <= tolerance
  }
  const direct = safeEval(evalNumeric, node, point)
  if (Number.isFinite(direct)) {
    if ((dir === "+" || approaches(node, direct, -1)) && (dir === "-" || approaches(node, direct, 1))) {
      steps.push({ expr: formatNumber(direct), note: "Direct substitution" })
      return { value: direct, steps }
    }
  }

  // indeterminate: try algebraic cancellation then L'Hôpital on quotients
  if (node.type === "binary" && node.op === "/") {
    let numN: AstNode = node.left,
      denN: AstNode = node.right
    const n0 = safeEval(evalNumeric, numN, point)
    const d0 = safeEval(evalNumeric, denN, point)
    const zeroZero = n0 === 0 && d0 === 0
    const isInfinity = (value: number) => Math.abs(value) === Infinity
    const infInf = isInfinity(n0) && isInfinity(d0)
    if (zeroZero) {
      // algebraic cancellation: factor out (x - point) from both if polynomial
      const simplified = simplifyAst(node)
      if (!sameAst(simplified, node)) {
        const retry = safeEval(evalNumeric, simplified, point)
        if (Number.isFinite(retry) && approaches(simplified, retry, -1) && approaches(simplified, retry, 1)) {
          steps.push({ expr: fmt(simplified), note: "Simplify / cancel common factor" })
          steps.push({ expr: formatNumber(retry), note: "Direct substitution" })
          return { value: retry, steps }
        }
      }
    }
    if (zeroZero || infInf) {
      try {
        let curN = numN,
          curD = denN
        let form = zeroZero ? "0/0" : "∞/∞"
        const ruleSteps: SymbolicStep[] = []
        for (let round = 0; round < 4; round++) {
          curN = differentiateAst(curN, variable)
          curD = differentiateAst(curD, variable)
          ruleSteps.push({ expr: `${fmt(curN)} / ${fmt(curD)}`, note: `L'Hôpital's rule (${form})` })
          const vn = safeEval(evalNumeric, curN, point)
          const vd = safeEval(evalNumeric, curD, point)
          if (Number.isFinite(vn) && Number.isFinite(vd) && vd !== 0 && Number.isFinite(vn / vd)) {
            const val = vn / vd
            const scale = Math.max(1, Math.abs(point))
            const definedOnSide = (side: -1 | 1) =>
              [1e-3, 1e-4, 1e-5].every((h) => Number.isFinite(safeEval(evalNumeric, node, point + side * scale * h)))
            const leftOk = dir === "+" || definedOnSide(-1)
            const rightOk = dir === "-" || definedOnSide(1)
            if (leftOk && rightOk) {
              steps.push(...ruleSteps, { expr: formatNumber(val), note: "Direct substitution" })
              return { value: val, steps }
            }
            break
          }
          if (vn === 0 && vd === 0) form = "0/0"
          else if (isInfinity(vn) && isInfinity(vd)) form = "∞/∞"
          else break
        }
      } catch {
        /* not differentiable symbolically (e.g. abs) — fall back to numerical probing */
      }
    }
  } else {
    // non-quotient indeterminate: try simplify + resubstitute
    const simplified = simplifyAst(node)
    if (!sameAst(simplified, node)) {
      const retry = safeEval(evalNumeric, simplified, point)
      if (Number.isFinite(retry) && approaches(simplified, retry, -1) && approaches(simplified, retry, 1)) {
        steps.push({ expr: fmt(simplified), note: "Simplify / cancel common factor" })
        steps.push({ expr: formatNumber(retry), note: "Direct substitution" })
        return { value: retry, steps }
      }
    }
  }

  // numerical fallback
  const hs = [1e-3, 1e-5, 1e-7, 1e-9, 1e-11, 1e-13, 1e-15].filter((h) => point + h !== point && point - h !== point)
  const converge = (side: -1 | 1): number | string | null => {
    const vals = hs.map((h) => safeEval(evalNumeric, node, point + side * h))
    const finite = vals.filter((v) => Number.isFinite(v)) as number[]
    if (finite.length < 2) {
      if (finite.length === 0) {
        const last = vals[vals.length - 1]
        // only genuine infinities diverge — NaN means the function is undefined there
        if (last === Infinity) return "∞"
        if (last === -Infinity) return "-∞"
      }
      return null
    }
    const last2 = finite.slice(-2)
    if (Math.abs(last2[1] - last2[0]) <= 1e-7 * Math.max(...last2.map(Math.abs), Number.MIN_VALUE)) {
      const decayingToZero =
        last2[1] === 0 ||
        (Math.abs(last2[1]) <= 1e-12 && Math.abs(last2[0]) <= 1e-12 && Math.abs(last2[1]) < 0.5 * Math.abs(finite[0]))
      if (decayingToZero) return 0
      const snapped = snapRational(finite[finite.length - 1])
      return snapped ? snapped.p / snapped.q : finite[finite.length - 1]
    }
    const estimate = extrapolate(vals.slice(-3)),
      previous = extrapolate(vals.slice(-4, -1))
    if (
      estimate !== null &&
      previous !== null &&
      Math.abs(estimate - previous) <= 1e-7 * Math.max(Math.abs(estimate), Math.abs(previous))
    ) {
      return estimate
    }
    // divergence check: magnitudes growing
    if (finite.length >= 3) {
      const tail = finite.slice(-3).map(Math.abs)
      const sameSign = finite.slice(-3).every((v) => Math.sign(v) === Math.sign(finite.at(-1)!))
      if (sameSign && tail[2] > tail[1] * 5 && tail[1] > tail[0] * 5) {
        const s = finite[finite.length - 1] >= 0 ? "∞" : "-∞"
        return s
      }
    }
    // slow logarithmic-style divergence: steady same-sign monotonic growth
    if (finite.length >= 4) {
      const tail4 = finite.slice(-4)
      const sameSign = tail4.every((v) => v > 0) || tail4.every((v) => v < 0)
      const growing = tail4.every((v, i) => i === 0 || Math.abs(v) > Math.abs(tail4[i - 1]) + 1)
      const last = tail4[tail4.length - 1]
      if (sameSign && growing && Math.abs(last) > 10) return last > 0 ? "∞" : "-∞"
    }
    return null
  }
  const leftL = converge(-1)
  const rightL = converge(1)
  const pick = dir === "+" ? rightL : dir === "-" ? leftL : null
  if (dir && typeof pick === "number") {
    steps.push({ expr: formatNumber(pick), note: `Approach from the ${dir === "+" ? "right" : "left"}` })
    return { value: pick, steps }
  }
  if (dir && typeof pick === "string") {
    steps.push({ expr: pick, note: `Approach from the ${dir === "+" ? "right" : "left"}` })
    return { value: pick, steps }
  }
  if (!dir) {
    if (
      typeof leftL === "number" &&
      typeof rightL === "number" &&
      Math.abs(leftL - rightL) <= 1e-7 * Math.max(Math.abs(leftL), Math.abs(rightL))
    ) {
      const val = leftL === 0 && rightL === 0 ? 0 : rightL
      steps.push({ expr: formatNumber(val), note: "Approach from both sides" })
      return { value: val, steps }
    }
    if (leftL === rightL && typeof leftL === "string") {
      steps.push({ expr: leftL, note: "Diverges" })
      return { value: leftL, steps }
    }
    throw new Error("Limit does not exist (left and right limits differ)")
  }
  throw new Error("Couldn't evaluate the limit")
}

function safeEval(evalNumeric: (ast: AstNode, x: number) => number, ast: AstNode, x: number): number {
  try {
    const v = evalNumeric(ast, x)
    return typeof v === "number" ? v : NaN
  } catch {
    return NaN
  }
}
