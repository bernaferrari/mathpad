import { factorKey, type MonomialFactor, type SymbolicFactor } from "./exact-value"
import {
  abs,
  addRational,
  integer,
  projectRational,
  rationalBinary,
  rationalRoot,
  reduce,
  type Rational,
} from "./rational"
import { PrecisionError } from "./limits"
import { boundsOf } from "./symbolic-bounds"

interface SymbolicTerm {
  coefficient: Rational
  factor: SymbolicFactor
}

export interface Symbolic {
  terms: SymbolicTerm[]
}
export type Scalar = Rational | Symbolic
const MAX_TERMS = 8
const MAX_RADICAND = 1_000_000
const MAX_CONSTANT_POWER = 32

const monomial = (fields: Partial<Omit<MonomialFactor, "kind">> = {}): MonomialFactor => ({
  kind: "monomial",
  piPower: 0,
  ePower: 0,
  square: 1,
  cube: 1,
  ...fields,
})
const IDENTITY = monomial()
const identityKey = factorKey(IDENTITY)
const isIdentity = (factor: SymbolicFactor) =>
  factor.kind === "monomial" && factor.piPower === 0 && factor.ePower === 0 && factor.square === 1 && factor.cube === 1
const term = (coefficient: Rational, factor: SymbolicFactor = IDENTITY): SymbolicTerm => ({ coefficient, factor })
export const isRational = (value: Scalar): value is Rational => "numerator" in value
const terms = (value: Scalar) => (isRational(value) ? [term(value)] : value.terms)
const single = (coefficient: Rational, factor: SymbolicFactor): Scalar =>
  coefficient.numerator === 0n || isIdentity(factor) ? coefficient : { terms: [term(coefficient, factor)] }

export const PI: Symbolic = { terms: [term(integer(1n), monomial({ piPower: 1 }))] }
export const E: Symbolic = { terms: [term(integer(1n), monomial({ ePower: 1 }))] }

function normalize(input: SymbolicTerm[], maxTerms = MAX_TERMS): Scalar | undefined {
  const grouped = new Map<string, SymbolicTerm>()
  for (const item of input) {
    if (item.coefficient.numerator === 0n) continue
    const key = factorKey(item.factor)
    const previous = grouped.get(key)
    const coefficient = previous ? addRational(previous.coefficient, item.coefficient) : item.coefficient
    if (coefficient.numerator === 0n) grouped.delete(key)
    else grouped.set(key, { ...item, coefficient })
  }
  if (!grouped.size) return integer(0n)
  if (grouped.size > maxTerms) return
  const rational = grouped.get(identityKey)
  if (grouped.size === 1 && rational) return rational.coefficient
  // Stable ordering makes both equality and cached dependency comparisons cheap.
  return { terms: [...grouped.keys()].sort().map((key) => grouped.get(key)!) }
}

export function negateExact(value: Scalar): Scalar {
  if (isRational(value)) return { ...value, numerator: -value.numerator }
  return {
    terms: value.terms.map((item) => ({
      ...item,
      coefficient: { ...item.coefficient, numerator: -item.coefficient.numerator },
    })),
  }
}

function gcd(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b]
  return a
}

function splitRoot(radicand: number, degree: 2 | 3) {
  let outside = 1
  for (let factor = 2; factor ** degree <= radicand; factor++) {
    const power = factor ** degree
    while (radicand % power === 0) {
      radicand /= power
      outside *= factor
    }
  }
  return { radicand, outside }
}

function productTerm(a: SymbolicTerm, b: SymbolicTerm): SymbolicTerm | undefined {
  const n = a.coefficient.numerator * b.coefficient.numerator
  const d = a.coefficient.denominator * b.coefficient.denominator
  if (isIdentity(a.factor)) return term(reduce(n, d), b.factor)
  if (isIdentity(b.factor)) return term(reduce(n, d), a.factor)
  if (a.factor.kind !== "monomial" || b.factor.kind !== "monomial") return
  const piPower = a.factor.piPower + b.factor.piPower
  const ePower = a.factor.ePower + b.factor.ePower
  if (Math.abs(piPower) > MAX_CONSTANT_POWER || Math.abs(ePower) > MAX_CONSTANT_POWER) return
  const shared = gcd(a.factor.square, b.factor.square)
  const square = (a.factor.square / shared) * (b.factor.square / shared)
  if (square > MAX_RADICAND) return
  const cubeProduct = a.factor.cube * b.factor.cube
  const cube =
    a.factor.cube === 1 || b.factor.cube === 1 ? { radicand: cubeProduct, outside: 1 } : splitRoot(cubeProduct, 3)
  if (cube.radicand > MAX_RADICAND) return
  return term(reduce(n * BigInt(shared * cube.outside), d), monomial({ piPower, ePower, square, cube: cube.radicand }))
}

function multiplyExact(left: Scalar, right: Scalar): Scalar | undefined {
  const products: SymbolicTerm[] = []
  for (const a of terms(left))
    for (const b of terms(right)) {
      if (a.coefficient.numerator === 0n || b.coefficient.numerator === 0n) continue
      const product = productTerm(a, b)
      if (!product) return
      products.push(product)
    }
  return normalize(products)
}

function proportionalRatio(left: Scalar, right: Symbolic): Rational | undefined {
  if (isRational(left) || left.terms.length !== right.terms.length) return
  if (!left.terms.every(({ factor }, i) => factorKey(factor) === factorKey(right.terms[i].factor))) return
  const first = left.terms[0].coefficient
  const other = right.terms[0].coefficient
  const ratio = reduce(first.numerator * other.denominator, first.denominator * other.numerator)
  const matches = left.terms.every(({ coefficient }, i) => {
    const rhs = right.terms[i].coefficient
    return (
      coefficient.numerator * rhs.denominator * ratio.denominator ===
      rhs.numerator * coefficient.denominator * ratio.numerator
    )
  })
  // An identical symbolic sum can only be cancelled after proving it is nonzero.
  if (matches && signOfExact(right) !== 0) return ratio
}

function divideExact(left: Scalar, right: Scalar): Scalar | undefined {
  if (!isRational(right)) {
    const ratio = proportionalRatio(left, right)
    if (ratio) return ratio
  }
  const divisors = terms(right)
  if (divisors.length !== 1 || divisors[0].factor.kind === "log") return
  const { coefficient, factor } = divisors[0]
  const { piPower, ePower, square, cube } = factor
  // 1/sqrt(s) = sqrt(s)/s and 1/cbrt(c) = cbrt(c²)/c.
  const root = splitRoot(cube * cube, 3)
  if (root.radicand > MAX_RADICAND) return
  const inverse = reduce(coefficient.denominator * BigInt(root.outside), coefficient.numerator * BigInt(square * cube))
  return multiplyExact(
    left,
    single(inverse, monomial({ piPower: -piPower, ePower: -ePower, square, cube: root.radicand })),
  )
}

export function rootExact(value: Scalar, degree: 2 | 3): Scalar | undefined {
  if (!isRational(value)) {
    if (value.terms.length !== 1) return
    const [{ coefficient, factor }] = value.terms
    if (factor.kind !== "monomial") return
    const { piPower, ePower, square, cube } = factor
    if (square !== 1 || cube !== 1 || piPower % degree !== 0 || ePower % degree !== 0) return
    const root = rootExact(coefficient, degree)
    return (
      root && multiplyExact(root, single(integer(1n), monomial({ piPower: piPower / degree, ePower: ePower / degree })))
    )
  }
  if (degree === 2 && value.numerator < 0n) return
  const rational = rationalRoot(value, degree)
  if (rational) return rational
  // root(n/d) = root(n*d^(degree-1))/d.
  const combined = abs(value.numerator) * value.denominator ** BigInt(degree - 1)
  if (combined > BigInt(MAX_RADICAND)) return
  const { radicand, outside } = splitRoot(Number(combined), degree)
  const coefficient = reduce(BigInt(value.numerator < 0n ? -outside : outside), value.denominator)
  return single(coefficient, degree === 2 ? monomial({ square: radicand }) : monomial({ cube: radicand }))
}

function powerMonomial(value: SymbolicTerm & { factor: MonomialFactor }, exponent: bigint): Scalar | undefined {
  const { factor, coefficient } = value
  const piPower = factor.piPower * Number(exponent)
  const ePower = factor.ePower * Number(exponent)
  if (Math.abs(piPower) > MAX_CONSTANT_POWER || Math.abs(ePower) > MAX_CONSTANT_POWER) return
  const cubeRemainder = exponent % 3n
  const cube = splitRoot(factor.cube ** Number(cubeRemainder), 3)
  if (cube.radicand > MAX_RADICAND) return
  const square = exponent % 2n === 0n ? 1 : factor.square
  const power = rationalBinary("^", coefficient, integer(exponent))
  if (!power) return
  const outside =
    BigInt(factor.square) ** (exponent / 2n) * BigInt(factor.cube) ** (exponent / 3n) * BigInt(cube.outside)
  return single(
    reduce(power.numerator * outside, power.denominator),
    monomial({ piPower, ePower, square, cube: cube.radicand }),
  )
}

function isEulerNumber(value: Scalar): boolean {
  if (isRational(value) || value.terms.length !== 1) return false
  const [{ coefficient, factor }] = value.terms
  return (
    coefficient.numerator === 1n &&
    coefficient.denominator === 1n &&
    factor.kind === "monomial" &&
    factor.ePower === 1 &&
    factor.piPower === 0 &&
    factor.square === 1 &&
    factor.cube === 1
  )
}

export function exactBinary(op: string, left: Scalar, right: Scalar): Scalar | undefined {
  if (op === "^" && isEulerNumber(left)) return expExact(right)
  if (op === "^" && isRational(right) && (right.denominator === 2n || right.denominator === 3n)) {
    // Odd roots of negatives are real ((-8)^(1/3) = -2); even roots stay complex.
    if (right.denominator === 2n && signOfExact(left) < 0) return
    const root = rootExact(left, right.denominator === 2n ? 2 : 3)
    return root && exactBinary("^", root, integer(right.numerator))
  }
  if (isRational(left) && isRational(right)) return rationalBinary(op, left, right)
  switch (op) {
    case "+":
      return normalize([...terms(left), ...terms(right)])
    case "-":
      return normalize([...terms(left), ...terms(negateExact(right))])
    case "*":
      return multiplyExact(left, right)
    case "/":
      return divideExact(left, right)
    case "^": {
      if (!isRational(right) || right.denominator !== 1n || abs(right.numerator) > 64n) return
      const magnitude = abs(right.numerator)
      let value: Scalar | undefined = integer(1n)
      const [first, ...rest] = terms(left)
      if (!rest.length && first.factor.kind === "monomial") {
        value = powerMonomial({ ...first, factor: first.factor }, magnitude)
      } else {
        let factor: Scalar | undefined = left
        for (let exponent = magnitude; exponent > 0n; exponent >>= 1n) {
          if (!factor || !value) return
          if (exponent & 1n) value = multiplyExact(value, factor)
          if (exponent > 1n) factor = multiplyExact(factor, factor)
        }
      }
      return value && right.numerator < 0n ? divideExact(integer(1n), value) : value
    }
  }
}

/** Prime-factor expansion of a positive rational, keeping the search bounded. */
function logTerms(value: Rational, scale = integer(1n)): SymbolicTerm[] | undefined {
  if (value.numerator <= 0n || value.numerator > BigInt(MAX_RADICAND) || value.denominator > BigInt(MAX_RADICAND))
    return
  const output: SymbolicTerm[] = []
  for (const [valuePart, sign] of [
    [value.numerator, 1n],
    [value.denominator, -1n],
  ]) {
    let remaining = Number(valuePart)
    for (let prime = 2; prime * prime <= remaining; prime++) {
      let count = 0
      while (remaining % prime === 0) {
        remaining /= prime
        count++
      }
      if (count)
        output.push(term(reduce(sign * BigInt(count) * scale.numerator, scale.denominator), { kind: "log", prime }))
    }
    if (remaining > 1)
      output.push(term(reduce(sign * scale.numerator, scale.denominator), { kind: "log", prime: remaining }))
  }
  return output
}

function naturalLog(value: Scalar): Scalar | undefined {
  if (isRational(value)) {
    const expanded = logTerms(value)
    return expanded && normalize(expanded)
  }
  if (value.terms.length !== 1) return
  const [{ coefficient, factor }] = value.terms
  if (factor.kind !== "monomial" || factor.piPower !== 0) return
  const base = logTerms(coefficient)
  const square = logTerms(integer(BigInt(factor.square)), reduce(1n, 2n))
  const cube = logTerms(integer(BigInt(factor.cube)), reduce(1n, 3n))
  if (base && square && cube) return normalize([term(integer(BigInt(factor.ePower))), ...base, ...square, ...cube])
}

export function logExact(value: Scalar, base?: Scalar): Scalar | undefined {
  const log = naturalLog(value)
  if (base === undefined) return log
  const baseLog = naturalLog(base)
  if (!log || !baseLog || (isRational(baseLog) && baseLog.numerator === 0n)) return
  if (isRational(log) && log.numerator === 0n) return log
  return exactBinary("/", log, baseLog)
}

export function expExact(value: Scalar): Scalar | undefined {
  let coefficient = integer(1n)
  let ePower = 0
  for (const { coefficient: exponent, factor } of terms(value)) {
    if (exponent.denominator !== 1n) return
    if (isIdentity(factor)) {
      if (abs(exponent.numerator) > BigInt(MAX_CONSTANT_POWER)) return
      ePower = Number(exponent.numerator)
      continue
    }
    if (factor.kind !== "log" || abs(exponent.numerator) > 64n) return
    const power = BigInt(factor.prime) ** abs(exponent.numerator)
    coefficient =
      exponent.numerator < 0n
        ? reduce(coefficient.numerator, coefficient.denominator * power)
        : reduce(coefficient.numerator * power, coefficient.denominator)
  }
  return single(coefficient, monomial({ ePower }))
}

export function signOfDifference(left: Scalar, right: Scalar): -1 | 0 | 1 {
  const difference = normalize([...terms(left), ...terms(negateExact(right))], 2 * MAX_TERMS)
  if (!difference) throw new Error("Symbolic comparison exceeds the supported size")
  return signOfExact(difference)
}

export function signOfExact(value: Scalar): -1 | 0 | 1 {
  if (isRational(value)) return value.numerator < 0n ? -1 : value.numerator > 0n ? 1 : 0
  if (value.terms.every((item) => item.coefficient.numerator > 0n)) return 1
  if (value.terms.every((item) => item.coefficient.numerator < 0n)) return -1
  const { low, high } = boundsOf(value)
  if (low.numerator > 0n) return 1
  if (high.numerator < 0n) return -1
  throw new PrecisionError()
}

export function approximateSymbolic(value: Symbolic): number {
  const { low, high } = boundsOf(value)
  if (low.numerator <= 0n && high.numerator >= 0n) throw new PrecisionError()
  const sum = addRational(low, high)
  const width = addRational(high, { ...low, numerator: -low.numerator })
  if (width.numerator * sum.denominator * 10n ** 14n > abs(sum.numerator) * width.denominator)
    throw new PrecisionError()
  return projectRational(reduce(sum.numerator, 2n * sum.denominator)).value
}

function sineOfPiMultiple(angle: Rational): Scalar | undefined {
  const d = angle.denominator
  const period = 2n * d
  let n = ((angle.numerator % period) + period) % period
  const sign = n > d ? -1n : 1n
  if (n > d) n -= d
  if (2n * n > d) n = d - n
  if (n === 0n) return integer(0n)
  if (2n * n === d) return integer(sign)
  if (6n * n === d) return reduce(sign, 2n)
  if (4n * n === d) return single(reduce(sign, 2n), monomial({ square: 2 }))
  if (3n * n === d) return single(reduce(sign, 2n), monomial({ square: 3 }))
}

export function trigExact(name: "sin" | "cos" | "tan", value: Scalar): Scalar | undefined {
  let angle: Rational
  if (isRational(value)) {
    if (value.numerator !== 0n) return
    angle = integer(0n)
  } else {
    if (value.terms.length !== 1) return
    const [{ coefficient, factor }] = value.terms
    if (
      factor.kind !== "monomial" ||
      factor.piPower !== 1 ||
      factor.ePower !== 0 ||
      factor.square !== 1 ||
      factor.cube !== 1
    )
      return
    angle = coefficient
  }
  if (name === "sin") return sineOfPiMultiple(angle)
  const cosine = sineOfPiMultiple(addRational(angle, reduce(1n, 2n)))
  if (name === "cos") return cosine
  if (!cosine) return
  if (isRational(cosine) && cosine.numerator === 0n) throw new Error("tan is undefined at odd multiples of π/2")
  const sine = sineOfPiMultiple(angle)
  return sine && divideExact(sine, cosine)
}
