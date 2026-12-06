import type { SymbolicFactor } from "./exact-value"
import { addRational, integer, reduce, type Rational } from "./rational"
import { DecimalIntervals, type DecimalInterval } from "./decimal-interval"
import type { Symbolic } from "./symbolic-scalar"

// Decimal prefixes from Calcula. The true constants are between each
// truncated prefix and that prefix plus one unit in its last place.
const PI =
  "314159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798214808651328230664709384460955058223172535940812848111745028410270193"
const E =
  "271828182845904523536028747135266249775724709369995957496696762772407663035354759457138217852516642742746639193200305992181741359662904357290033429526059563073813232862794"
const defaultPrecision = new DecimalIntervals(64)

export function constantBounds(constant: "pi" | "e", context: DecimalIntervals): DecimalInterval {
  const low = BigInt((constant === "pi" ? PI : E).slice(0, context.digits + 1))
  return { low, high: low + 1n }
}

const logsByContext = new WeakMap<DecimalIntervals, Map<number, DecimalInterval>>()
function logBounds(prime: number, context: DecimalIntervals): DecimalInterval {
  let logs = logsByContext.get(context)
  if (!logs) logsByContext.set(context, (logs = new Map()))
  const cached = logs.get(prime)
  if (cached) return cached
  const bounds = context.log(context.ratio(BigInt(prime), 1n))
  if (logs.size < 128) logs.set(prime, bounds)
  return bounds
}

export function factorBounds(factor: SymbolicFactor, context: DecimalIntervals): DecimalInterval {
  if (factor.kind === "log") return logBounds(factor.prime, context)
  const pi = factor.piPower === 0 ? context.one : context.power(constantBounds("pi", context), factor.piPower)
  const e = factor.ePower === 0 ? context.one : context.power(constantBounds("e", context), factor.ePower)
  const square = factor.square === 1 ? context.one : context.root(context.ratio(BigInt(factor.square), 1n), 2)
  const cube = factor.cube === 1 ? context.one : context.root(context.ratio(BigInt(factor.cube), 1n), 3)
  return context.multiply(context.multiply(pi, e), context.multiply(square, cube))
}

export function boundsOf(value: Symbolic): { low: Rational; high: Rational } {
  let low = integer(0n)
  let high = integer(0n)
  for (const { coefficient, factor } of value.terms) {
    const interval = factorBounds(factor, defaultPrecision)
    const denominator = coefficient.denominator * defaultPrecision.scale
    const positive = coefficient.numerator > 0n
    low = addRational(low, reduce(coefficient.numerator * (positive ? interval.low : interval.high), denominator))
    high = addRational(high, reduce(coefficient.numerator * (positive ? interval.high : interval.low), denominator))
  }
  return { low, high }
}
