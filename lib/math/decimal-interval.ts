import { integerRoot, type Rational } from "./rational"
import { PrecisionError, type ExecutionBudget } from "./limits"

export interface DecimalInterval {
  low: bigint
  high: bigint
}

/** The adaptive evaluator can hand an unsupported operation back to the existing engine. */
export class UnsupportedPrecisionOperation extends Error {}

function floorDivide(n: bigint, d: bigint): bigint {
  if (d < 0n) return floorDivide(-n, -d)
  const quotient = n / d
  return n % d < 0n ? quotient - 1n : quotient
}

const ceilDivide = (n: bigint, d: bigint) => -floorDivide(-n, d)
const min = (a: bigint, b: bigint) => a < b ? a : b
const max = (a: bigint, b: bigint) => a > b ? a : b

/** Fixed decimal scale with outward rounding. All arithmetic encloses the real result. */
export class DecimalIntervals {
  readonly scale: bigint
  readonly zero: DecimalInterval = { low: 0n, high: 0n }
  readonly one: DecimalInterval
  private readonly limit: bigint
  private logTwo?: DecimalInterval

  constructor(readonly digits: number, private readonly budget?: ExecutionBudget) {
    this.scale = 10n ** BigInt(digits)
    this.one = { low: this.scale, high: this.scale }
    this.limit = this.scale * 10n ** 700n
  }

  rational(value: Rational): DecimalInterval {
    return this.ratio(value.numerator, value.denominator)
  }

  ratio(n: bigint, d: bigint): DecimalInterval {
    return this.bounded({ low: floorDivide(n * this.scale, d), high: ceilDivide(n * this.scale, d) })
  }

  add(a: DecimalInterval, b: DecimalInterval): DecimalInterval {
    return this.bounded({ low: a.low + b.low, high: a.high + b.high })
  }

  negate(value: DecimalInterval): DecimalInterval {
    return { low: -value.high, high: -value.low }
  }

  multiply(a: DecimalInterval, b: DecimalInterval): DecimalInterval {
    const products = [a.low * b.low, a.low * b.high, a.high * b.low, a.high * b.high]
    return this.bounded({
      low: floorDivide(products.reduce(min), this.scale),
      high: ceilDivide(products.reduce(max), this.scale),
    })
  }

  divide(a: DecimalInterval, b: DecimalInterval): DecimalInterval {
    if (b.low <= 0n && b.high >= 0n) {
      if (b.low === b.high) throw new UnsupportedPrecisionOperation()
      throw new PrecisionError()
    }
    const numerators = [a.low * this.scale, a.high * this.scale]
    const denominators = [b.low, b.high]
    return this.bounded({
      low: numerators.flatMap(n => denominators.map(d => floorDivide(n, d))).reduce(min),
      high: numerators.flatMap(n => denominators.map(d => ceilDivide(n, d))).reduce(max),
    })
  }

  private byInteger(value: DecimalInterval, divisor: bigint): DecimalInterval {
    return { low: floorDivide(value.low, divisor), high: ceilDivide(value.high, divisor) }
  }

  power(base: DecimalInterval, exponent: number): DecimalInterval {
    if (exponent < 0) return this.divide(this.one, this.power(base, -exponent))
    let result = this.one
    for (let n = exponent; n > 0; n >>= 1) {
      if (n & 1) result = this.multiply(result, base)
      if (n > 1) base = this.multiply(base, base)
    }
    return result
  }

  root(value: DecimalInterval, degree: 2 | 3): DecimalInterval {
    if (degree === 2 && value.low < 0n) {
      if (value.high < 0n) throw new UnsupportedPrecisionOperation()
      throw new PrecisionError()
    }
    const scale = this.scale ** BigInt(degree - 1)
    const bound = (point: bigint, upper: boolean) => {
      const negative = point < 0n
      const radicand = (negative ? -point : point) * scale
      const root = integerRoot(radicand, degree)
      const ceiling = root ** BigInt(degree) === radicand ? root : root + 1n
      return negative ? (upper ? -root : -ceiling) : (upper ? ceiling : root)
    }
    return { low: bound(value.low, false), high: bound(value.high, true) }
  }

  // The argument is in [1, 2]. Evaluate 2 atanh((n-d)/(n+d)).
  private logRatio(n: bigint, d: bigint): DecimalInterval {
    const z = this.ratio(n - d, n + d)
    const zSquared = this.multiply(z, z)
    let power = z
    let sum = this.zero
    for (let i = 0; i < Math.ceil(this.digits * 1.1) + 8; i++) {
      this.checkpoint(i)
      sum = this.add(sum, this.byInteger(power, BigInt(2 * i + 1)))
      power = this.multiply(power, zSquared)
    }
    // The remaining terms are bounded by 2 times the next power times 9/8.
    return { low: 2n * sum.low, high: 2n * sum.high + 3n * power.high }
  }

  private logPoint(point: bigint): DecimalInterval {
    const guess = point.toString(2).length - this.scale.toString(2).length
    const enough = guess >= 0 ? point >= this.scale << BigInt(guess) : point << BigInt(-guess) >= this.scale
    const exponent = enough ? guess : guess - 1
    const n = exponent < 0 ? point << BigInt(-exponent) : point
    const d = exponent > 0 ? this.scale << BigInt(exponent) : this.scale
    const residual = this.logRatio(n, d)
    if (exponent === 0) return residual
    this.logTwo ??= this.logRatio(2n, 1n)
    const low = this.logTwo.low * BigInt(exponent)
    const high = this.logTwo.high * BigInt(exponent)
    return this.add(residual, { low: min(low, high), high: max(low, high) })
  }

  log(value: DecimalInterval): DecimalInterval {
    if (value.high <= 0n) throw new UnsupportedPrecisionOperation()
    if (value.low <= 0n) throw new PrecisionError()
    const low = this.logPoint(value.low)
    if (value.low === value.high) return low
    return { low: low.low, high: this.logPoint(value.high).high }
  }

  private expPoint(point: bigint): DecimalInterval {
    if (point < 0n) return this.divide(this.one, this.expPoint(-point))
    if (point > 1024n * this.scale) throw new UnsupportedPrecisionOperation()
    let halves = 0
    while (point * 2n > this.scale << BigInt(halves)) halves++
    const x = this.byInteger({ low: point, high: point }, 1n << BigInt(halves))
    let term = this.one
    let sum = this.one
    for (let i = 1; i <= this.digits + 8; i++) {
      this.checkpoint(i)
      term = this.byInteger(this.multiply(term, x), BigInt(i))
      sum = this.add(sum, term)
    }
    // x <= 1/2 and successive terms decrease at least geometrically.
    sum = { low: sum.low, high: sum.high + term.high }
    for (let i = 0; i < halves; i++) sum = this.multiply(sum, sum)
    return sum
  }

  exp(value: DecimalInterval): DecimalInterval {
    const low = this.expPoint(value.low)
    if (value.low === value.high) return low
    return { low: low.low, high: this.expPoint(value.high).high }
  }

  private trigPoint(point: bigint, sine: boolean): DecimalInterval {
    if (point < 0n) {
      const positive = this.trigPoint(-point, sine)
      return sine ? this.negate(positive) : positive
    }
    const x = { low: point, high: point }
    const square = this.multiply(x, x)
    let term = sine ? x : this.one
    let sum = term
    for (let i = 1; i <= Math.ceil(this.digits / 2) + 8; i++) {
      this.checkpoint(i)
      const second = 2 * i + (sine ? 1 : 0)
      term = this.byInteger(this.multiply(term, square), BigInt(second * (second - 1)))
      sum = this.add(sum, i % 2 ? this.negate(term) : term)
    }
    // On [-1, 1], the alternating tail is no larger than the last term.
    return { low: sum.low - term.high, high: sum.high + term.high }
  }

  trig(value: DecimalInterval, sine: boolean): DecimalInterval {
    if (value.low < -this.scale || value.high > this.scale) throw new UnsupportedPrecisionOperation()
    if (value.low === value.high) return this.trigPoint(value.low, sine)
    // On this interval sin increases. cos decreases with distance from zero.
    if (sine) return { low: this.trigPoint(value.low, true).low, high: this.trigPoint(value.high, true).high }
    const near = value.low >= 0n ? value.low : value.high <= 0n ? -value.high : 0n
    const far = max(-value.low, value.high)
    return { low: this.trigPoint(far, false).low, high: this.trigPoint(near, false).high }
  }

  private bounded(value: DecimalInterval): DecimalInterval {
    if (value.low < -this.limit || value.high > this.limit) throw new UnsupportedPrecisionOperation()
    return value
  }

  private checkpoint(iteration: number) {
    if (iteration % 8 === 0) this.budget?.check(8)
  }
}
