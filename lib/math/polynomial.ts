import type { AstNode } from "./parser"
import { projectRational } from "./rational"

interface CoefficientArithmetic<T> {
  zero: T
  one: T
  add: (a: T, b: T) => T
  multiply: (a: T, b: T) => T
  negate: (a: T) => T
  divide: (a: T, b: T) => T
  isZero: (a: T) => boolean
}

function boundedPolynomial<T>(node: AstNode, variable: string, constant: (node: AstNode) => T | null, math: CoefficientArithmetic<T>, maxDegree = 2): T[] | null {
  const trim = (p: T[]) => {
    while (p.length > 1 && math.isZero(p[p.length - 1])) p.pop()
    return p
  }
  const multiply = (a: T[], b: T[]) => {
    if (a.length + b.length - 2 > maxDegree) return null
    const out = Array<T>(a.length + b.length - 1).fill(math.zero)
    a.forEach((x, i) => {
      if (!math.isZero(x)) b.forEach((y, j) => {
        if (!math.isZero(y)) out[i + j] = math.add(out[i + j], math.multiply(x, y))
      })
    })
    return trim(out)
  }
  const visit = (n: AstNode): T[] | null => {
    if (n.type === "identifier" && n.name === variable) return [math.zero, math.one]
    if (n.type === "number" || n.type === "identifier") {
      const value = constant(n)
      return value === null ? null : [value]
    }
    if (n.type === "unary" && ["+", "-"].includes(n.op)) {
      const p = visit(n.expr)
      return p && (n.op === "-" ? p.map(math.negate) : p)
    }
    if (n.type !== "binary") return null
    const left = visit(n.left), right = visit(n.right)
    if (!left || !right) return null
    if (n.op === "+" || n.op === "-") {
      const out = Array.from({length: Math.max(left.length, right.length)}, (_, i) => {
        const term = right[i] ?? math.zero
        return math.add(left[i] ?? math.zero, n.op === "+" ? term : math.negate(term))
      })
      return trim(out)
    }
    if (n.op === "*") return multiply(left, right)
    if (n.op === "/" && right.length === 1 && !math.isZero(right[0])) return left.map(x => math.divide(x, right[0]))
    if (n.op === "^" && right.length === 1) {
      if (math.isZero(right[0])) return [math.one]
      if (math.isZero(math.add(right[0], math.negate(math.one)))) return left
      const two = math.add(math.one, math.one)
      if (math.isZero(math.add(right[0], math.negate(two)))) return multiply(left, left)
      if (n.right.type === "number" && Number.isInteger(n.right.value) && n.right.value > 2 && n.right.value <= maxDegree) {
        const exponent = n.right.value
        let exactExponent = two
        for (let i = 2; i < exponent; i++) exactExponent = math.add(exactExponent, math.one)
        if (!math.isZero(math.add(right[0], math.negate(exactExponent)))) return null
        let power: T[] | null = left
        for (let i = 1; i < exponent && power; i++) power = multiply(power, left)
        return power
      }
    }
    return null
  }
  return visit(node)
}

/** Coefficients c + bx + ax², derived from syntax rather than sampled guesses. */
export function polynomialCoefficients(node: AstNode, variable: string, constant: (node: AstNode) => number | null): number[] | null {
  const result = boundedPolynomial(node, variable, n => {
    const value = constant(n)
    return value !== null && Number.isFinite(value) ? value : null
  }, {
    zero: 0, one: 1, add: (a,b) => a + b, multiply: (a,b) => a * b,
    negate: a => -a, divide: (a,b) => a / b, isZero: a => a === 0,
  })
  return result && result.every(Number.isFinite) ? result : null
}

const ZERO = BigInt(0), ONE = BigInt(1), FOUR = BigInt(4)

type Rational = readonly [numerator: bigint, denominator: bigint]
const zero: Rational = [ZERO, ONE]
const one: Rational = [ONE, ONE]

function rational(n: bigint, d: bigint): Rational {
  if (n === ZERO) return zero
  if (d < ZERO) { n = -n; d = -d }
  if (n.toString().length > 2000 || d.toString().length > 2000) throw new RangeError("Exact coefficient too large")
  let a = n < ZERO ? -n : n, b = d
  while (b !== ZERO) [a, b] = [b, a % b]
  return [n / a, d / a]
}

const rationalMath: CoefficientArithmetic<Rational> = {
  zero, one,
  add: ([a,b], [c,d]) => rational(a*d + b*c, b*d),
  multiply: ([a,b], [c,d]) => rational(a*c, b*d),
  divide: ([a,b], [c,d]) => rational(a*d, b*c),
  negate: ([a,b]) => [-a,b],
  isZero: ([a]) => a === ZERO,
}

function literalRational(literal: string): Rational | null {
  const [mantissa, exponent = "0"] = literal.toLowerCase().split("e")
  const [whole, fraction = ""] = mantissa.split(".")
  const power = Number(exponent) - fraction.length
  if (mantissa.length > 128 || !Number.isInteger(power) || Math.abs(power) > 400) return null
  const n = BigInt(whole + fraction)
  const factor = BigInt("1" + "0".repeat(Math.abs(power)))
  return power >= 0 ? rational(n * factor, ONE) : rational(n, factor)
}

function rationalNumber([n,d]: Rational): number {
  if (n === ZERO) return 0
  const numerator = (n < ZERO ? -n : n).toString(), denominator = d.toString()
  const mantissa = (digits: string) => Number(digits[0] + "." + digits.slice(1, 17))
  return Number(`${n < ZERO ? "-" : ""}${mantissa(numerator) / mantissa(denominator)}e${numerator.length - denominator.length}`)
}

function literalPolynomial(node: AstNode, variable: string, maxDegree = 2): Rational[] | null {
  let literals = 0
  return boundedPolynomial(node, variable, leaf => {
    if (++literals > 128) throw new RangeError("Too many exact coefficients")
    return leaf.type === "number" && leaf.literal ? literalRational(leaf.literal) : null
  }, rationalMath, maxDegree)
}

/** Combine literal decimal coefficients exactly before projecting the residual to numbers. */
export function literalPolynomialCoefficients(node: AstNode, variable: string, maxDegree = 2): number[] | null {
  try {
    const coefficients = literalPolynomial(node, variable, maxDegree)
    return coefficients?.map(([numerator, denominator]) => projectRational({numerator, denominator}).value) ?? null
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/** Prove literal polynomial identities without rounding coefficients. */
export function isLiteralZeroPolynomial(node: AstNode, variable: string): boolean {
  try {
    const coefficients = literalPolynomial(node, variable)
    return coefficients !== null && coefficients.every(rationalMath.isZero)
  } catch (error) {
    if (error instanceof RangeError) return false
    throw error
  }
}

/** Recheck a near-zero discriminant with the decimal literals as written. */
export function exactQuadraticDiscriminant(left: AstNode, right: AstNode, variable: string, scale: number): number | null {
  try {
    const coefficients = literalPolynomial({type: "binary", op: "-", left, right}, variable)
    if (!coefficients || coefficients.length !== 3) return null
    const [c,b,a] = coefficients
    const {add, multiply, negate, divide} = rationalMath
    const disc = add(multiply(b,b), negate(multiply([FOUR,ONE], multiply(a,c))))
    if (disc[0] === ZERO) return 0
    const factor = literalRational(String(scale))
    if (!factor) return null
    const value = rationalNumber(divide(disc, multiply(factor,factor)))
    return value === 0 ? Math.sign(Number(disc[0])) * Number.MIN_VALUE : value
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/**
 * Exact slope of a literally affine expression — `1e12 + 1.03*x` — read from
 * the decimal literals as written, so a large vertical offset never quantizes
 * the answer the way sampled probes would. Literal numeric leaves only: an
 * identifier other than the variable is a runtime binding, not a constant.
 * Null when the expression is not literally affine or too large to check.
 */
export function literalAffineSlope(node: AstNode, variable: string): number | null {
  try {
    let literals = 0
    const coefficients = boundedPolynomial(node, variable, n => {
      if (++literals > 128) throw new RangeError("Too many exact coefficients")
      return n.type === "number" && n.literal ? literalRational(n.literal) : null
    }, rationalMath)
    if (!coefficients || coefficients.length > 2) return null
    const [n, d] = coefficients[1] ?? zero
    return projectRational({numerator: n, denominator: d}).value
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/** Constant and first-degree coefficients for a system; rejects products of unknowns. */
export function linearCoefficients(node: AstNode, variables: string[], constant: (node: AstNode) => number | null): number[] | null {
  const visit = (n: AstNode): number[] | null => {
    if (n.type === "number" || n.type === "identifier") {
      const index = n.type === "identifier" ? variables.indexOf(n.name) : -1
      const value = index < 0 ? constant(n) : 0
      if (value === null || !Number.isFinite(value)) return null
      return [value, ...variables.map((_, i) => i === index ? 1 : 0)]
    }
    if (n.type === "unary" && ["+", "-"].includes(n.op)) {
      const p = visit(n.expr)
      return p && p.map((x) => n.op === "-" ? -x : x)
    }
    if (n.type !== "binary") return null
    const left = visit(n.left), right = visit(n.right)
    if (!left || !right) return null
    const leftConstant = left.slice(1).every((v) => v === 0)
    const rightConstant = right.slice(1).every((v) => v === 0)
    if (n.op === "+" || n.op === "-") return left.map((v, i) => v + (n.op === "+" ? 1 : -1) * right[i])
    if (n.op === "*" && (leftConstant || rightConstant)) return leftConstant ? right.map((v) => v * left[0]) : left.map((v) => v * right[0])
    if (n.op === "/" && rightConstant && right[0] !== 0) return left.map((v) => v / right[0])
    if (n.op === "^" && rightConstant && right[0] === 1) return left
    return null
  }
  const result = visit(node)
  return result && result.every(Number.isFinite) ? result : null
}
