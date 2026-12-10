import type { ExactFraction } from "./exact-value"

export type Rational = { numerator: bigint; denominator: bigint }
// A bounded exact path for scalar arithmetic. Numerical algorithms keep
// using doubles, and very large intermediate values have a fixed cap.
const MAX_DIGITS = 2048
const LIMIT = 10n ** BigInt(MAX_DIGITS)
export const abs = (value: bigint) => (value < 0n ? -value : value)
export const integer = (numerator: bigint): Rational => ({ numerator, denominator: 1n })

export function reduce(numerator: bigint, denominator: bigint): Rational {
  if (denominator === 0n) throw new Error("Division by zero")
  if (numerator === 0n) return integer(0n)
  if (denominator === 1n) {
    if (abs(numerator) >= LIMIT) throw new Error("Exact calculation is too large (overflow)")
    return integer(numerator)
  }
  let a = abs(numerator)
  let b = abs(denominator)
  while (b !== 0n) [a, b] = [b, a % b]
  const divisor = denominator < 0n ? -a : a
  const n = numerator / divisor
  const d = denominator / divisor
  if (abs(n) >= LIMIT || d >= LIMIT) throw new Error("Exact calculation is too large (overflow)")
  return { numerator: n, denominator: d }
}

export function addRational(a: Rational, b: Rational): Rational {
  return reduce(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator)
}

export function multiplyRational(a: Rational, b: Rational): Rational {
  return reduce(a.numerator * b.numerator, a.denominator * b.denominator)
}

export function divideRational(a: Rational, b: Rational): Rational {
  return reduce(a.numerator * b.denominator, a.denominator * b.numerator)
}

export function fromLiteral(literal: string): Rational | undefined {
  const match = /^(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(literal)
  if (!match) return
  const [, whole, fraction = "", exponent = "0"] = match
  const significant = (whole + fraction).replace(/^0+/, "")
  if (!significant) return integer(0n)
  const digits = significant.replace(/0+$/, "")
  const scale = Number(exponent) - fraction.length + significant.length - digits.length
  if (digits.length > MAX_DIGITS || !Number.isInteger(scale) || Math.abs(scale) >= MAX_DIGITS)
    throw new Error("Exact calculation exceeds the supported precision")
  const coefficient = BigInt(digits)
  if (scale >= 0) return reduce(coefficient * 10n ** BigInt(scale), 1n)
  return reduce(coefficient, 10n ** BigInt(-scale))
}

export function fractionEqualsDecimal(fraction: ExactFraction, decimal: string): boolean {
  const negative = decimal.startsWith("-")
  const value = fromLiteral(negative ? decimal.slice(1) : decimal)
  return (
    value !== undefined &&
    String(negative ? -value.numerator : value.numerator) === fraction[0] &&
    String(value.denominator) === fraction[1]
  )
}

export function power(base: Rational, exponent: bigint): Rational {
  if (exponent < 0n) return power(reduce(base.denominator, base.numerator), -exponent)
  if (exponent > 100_000n) {
    if (base.denominator === 1n && abs(base.numerator) <= 1n)
      return integer(base.numerator === -1n && exponent % 2n === 0n ? 1n : base.numerator)
    throw new Error("Exact exponent is too large (overflow)")
  }
  let factor = base
  let result = integer(1n)
  for (let e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) result = reduce(result.numerator * factor.numerator, result.denominator * factor.denominator)
    if (e > 1n) factor = reduce(factor.numerator ** 2n, factor.denominator ** 2n)
  }
  return result
}

/** Find the integer root, then prove it by raising it back to the original power. */
function perfectRoot(value: bigint, degree: 2 | 3): bigint | undefined {
  const root = integerRoot(value, degree)
  return root ** BigInt(degree) === value ? root : undefined
}

export function integerRoot(value: bigint, degree: 2 | 3): bigint {
  if (value < 2n) return value
  const exponent = BigInt(degree)
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / degree))
  for (;;) {
    const next = ((exponent - 1n) * root + value / root ** (exponent - 1n)) / exponent
    if (next >= root) return root
    root = next
  }
}

export function rationalRoot(value: Rational, degree: 2 | 3): Rational | undefined {
  if (degree === 2 && value.numerator < 0n) return
  const n = perfectRoot(abs(value.numerator), degree)
  if (n === undefined) return
  const d = perfectRoot(value.denominator, degree)
  if (d !== undefined) return { numerator: value.numerator < 0n ? -n : n, denominator: d }
}

export function rationalBinary(op: string, left: Rational, right: Rational): Rational | undefined {
  const { numerator: a, denominator: b } = left
  const { numerator: c, denominator: d } = right
  switch (op) {
    case "+":
      return reduce(a * d + b * c, b * d)
    case "-":
      return reduce(a * d - b * c, b * d)
    case "*":
      return multiplyRational(left, right)
    case "/":
      return divideRational(left, right)
    case "^": {
      if (d === 1n) return power(left, c)
      // Odd roots of negatives are real ((-8)^(1/3) = -2); even roots stay complex.
      if ((a >= 0n && d === 2n) || d === 3n) {
        const root = rationalRoot(left, d === 2n ? 2 : 3)
        if (root) return power(root, c)
      }
      return
    }
    case "%":
    case "mod": {
      if (c === 0n) throw new Error("Modulo by zero")
      const divisor = b * c
      const rest = (a * d) % divisor
      const remainder = rest !== 0n && rest < 0n !== divisor < 0n ? rest + divisor : rest
      return reduce(remainder, b * d)
    }
  }
  return undefined
}

export function compareRationals(op: string, left: Rational, right: Rational): boolean {
  const a = left.numerator * right.denominator
  const b = right.numerator * left.denominator
  switch (op) {
    case "==":
      return a === b
    case "!=":
      return a !== b
    case "<":
      return a < b
    case "<=":
      return a <= b
    case ">":
      return a > b
    case ">=":
      return a >= b
    default:
      return false
  }
}

/** Keep the numerical API and retain the digits of integers wider than it. */
export function projectRational({ numerator, denominator }: Rational): {
  value: number
  exactInteger?: string
  fraction?: ExactFraction
} {
  if (denominator === 1n) {
    const value = Number(numerator)
    if (!Number.isFinite(value)) throw new Error("The result is too large to represent (overflow)")
    return Number.isSafeInteger(value) ? { value } : { value, exactInteger: String(numerator) }
  }
  // Round once at the double boundary, using exact quotient and remainder.
  // Subnormal numbers all share the same step (2^-1074).
  const magnitude = abs(numerator)
  const guess = magnitude.toString(2).length - denominator.toString(2).length
  const reachesGuess =
    guess >= 0 ? magnitude >= denominator << BigInt(guess) : magnitude << BigInt(-guess) >= denominator
  const exponent = reachesGuess ? guess : guess - 1
  const step = Math.max(exponent - 52, -1074)
  const dividend = step < 0 ? magnitude << BigInt(-step) : magnitude
  const divisor = step > 0 ? denominator << BigInt(step) : denominator
  let significand = dividend / divisor
  const twiceRemainder = 2n * (dividend % divisor)
  if (twiceRemainder > divisor || (twiceRemainder === divisor && significand % 2n !== 0n)) significand += 1n
  const rounded = Number(significand) * 2 ** step
  const value = numerator < 0n ? -rounded : rounded
  if (!Number.isFinite(value)) throw new Error("The result is too large to represent (overflow)")
  if (value === 0) throw new Error("The result is too small to represent (underflow)")
  return { value, fraction: [String(numerator), String(denominator)] }
}
