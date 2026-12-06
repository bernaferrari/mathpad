/** Stable arithmetic shared by calculator and dataframe statistics. */
export function scaledNumbers(numbers: number[], scale: number): number[] {
  return numbers.map((value) => {
    const scaled = value / scale
    if (value !== 0 && scaled === 0) throw new Error("These values span too much numeric precision to combine safely")
    return scaled
  })
}

/**
 * Decimals as typed (9.78, 14.50) are sums of integers in disguise: scale them
 * to integers, add exactly, and divide once. The result is the correctly
 * rounded value, so mean([9.78, 9.84, 9.81, 9.79, 9.83]) is 9.81, not
 * 9.809999999999999. Null when any value isn't a short exact decimal.
 */
function exactDecimalSum(numbers: number[]): { total: number; scale: number } | null {
  let digits = 0
  for (const value of numbers) {
    if (!Number.isFinite(value)) return null
    const text = String(Math.abs(value))
    if (text.includes("e")) return null
    const dot = text.indexOf(".")
    digits = Math.max(digits, dot < 0 ? 0 : text.length - dot - 1)
  }
  if (digits > 12) return null
  const scale = 10 ** digits
  let total = 0
  for (const value of numbers) {
    const scaled = Math.round(value * scale)
    if (!Number.isSafeInteger(scaled) || scaled / scale !== value) return null
    total += scaled
    if (!Number.isSafeInteger(total)) return null
  }
  return { total, scale }
}

export function compensatedSum(numbers: number[]): number {
  const exact = exactDecimalSum(numbers)
  if (exact) return exact.total / exact.scale
  if (numbers.some((value) => !Number.isFinite(value))) return numbers.reduce((sum, value) => sum + value, 0)
  let total = 0,
    compensation = 0
  for (const value of numbers) {
    const next = total + value
    if (!Number.isFinite(next)) {
      const scale = numbers.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
      return compensatedSum(scaledNumbers(numbers, scale)) * scale
    }
    compensation += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total
    total = next
  }
  return total + compensation
}

export function mean(numbers: number[]): number {
  const exact = exactDecimalSum(numbers)
  if (exact && Number.isSafeInteger(exact.scale * numbers.length)) return exact.total / (exact.scale * numbers.length)
  const sum = compensatedSum(numbers)
  if (Number.isFinite(sum)) return sum / numbers.length
  const scale = numbers.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
  return (compensatedSum(scaledNumbers(numbers, scale)) / numbers.length) * scale
}

export function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[middle]
  const a = sorted[middle - 1],
    b = sorted[middle]
  return Math.sign(a) === Math.sign(b) ? a + (b - a) / 2 : a / 2 + b / 2
}

/** Center relative to an observed value, preserving offsets smaller than its ULP. */
function centered(numbers: number[]) {
  const anchor = numbers[0]
  const halved = numbers.some((n) => !Number.isFinite(n - anchor))
  const difference = (n: number) => (halved ? n / 2 - anchor / 2 : n - anchor)
  const deltas = numbers.map(difference)
  const scale = deltas.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
  const normalized = scale === 0 ? deltas : deltas.map((n) => n / scale)
  const offset = compensatedSum(normalized) / numbers.length
  return { anchor, scale, factor: halved ? 2 : 1, offset, difference, values: normalized.map((n) => n - offset) }
}

/** Scaled sum of squared deviations avoids overflow, underflow, and mean rounding. */
export function standardDeviation(numbers: number[]): number {
  const c = centered(numbers)
  const squares = compensatedSum(c.values.map((n) => n * n))
  return c.scale * Math.sqrt(squares / numbers.length) * c.factor
}

/** Correlation and regression share the same centered, scaled moments. */
export function pairedMoments(x: number[], y: number[]) {
  const cx = centered(x),
    cy = centered(y)
  let xx = 0,
    yy = 0,
    xy = 0
  for (let i = 0; i < x.length; i++) {
    xx += cx.values[i] * cx.values[i]
    yy += cy.values[i] * cy.values[i]
    xy += cx.values[i] * cy.values[i]
  }
  return { cx, cy, xx, yy, xy }
}

export function correlation(x: number[], y: number[]): number {
  const { xx, yy, xy } = pairedMoments(x, y)
  if (xx === 0 || yy === 0) throw new Error("corr needs two lists with varying values")
  return Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy)))
}

export function linearRegression(x: number[], y: number[]) {
  const { cx, cy, xx, yy, xy } = pairedMoments(x, y)
  if (xx === 0) throw new Error("linreg needs varying x values")
  const coefficient = xy / xx
  const ratio = cy.scale / cx.scale
  const slope =
    cy.scale === 0
      ? 0
      : Number.isFinite(ratio) && ratio !== 0
        ? coefficient * ratio * (cy.factor / cx.factor)
        : (coefficient / cx.scale) * cy.scale * (cy.factor / cx.factor)
  const predict = (value: number) => {
    if (cy.scale === 0) return cy.anchor
    const delta = cx.difference(value) / cx.scale
    return cy.anchor + (cy.offset + coefficient * (delta - cx.offset)) * cy.scale * cy.factor
  }
  const intercept = predict(0)
  const r = yy === 0 ? 1 : Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy)))
  return { slope, intercept, r2: r * r, predict }
}
