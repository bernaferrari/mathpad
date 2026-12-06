import { localizeNumberText, type DecimalMark } from "./locale"

/**
 * Move one digit at the literal's written precision per six horizontal pixels.
 * Keep a scientific exponent fixed and edit its mantissa. Shift multiplies
 * the step by ten and Alt reveals one finer digit. BigInt keeps the edit exact.
 */
export function scrubbedNumber(
  original: string,
  dx: number,
  modifiers: { altKey: boolean; shiftKey: boolean },
  decimal: DecimalMark,
): string {
  const steps = Math.round(dx / 6)
  if (!steps || !Number.isSafeInteger(steps)) return original
  const literal = original.replaceAll("_", "")
  const parts = /^(-?)(\d*)(?:[.,](\d*))?([eE][+-]?\d+)?$/.exec(literal)
  if (!parts) return original
  const [, sign, whole, fraction = "", exponent = ""] = parts
  const digits = whole + fraction
  if (!digits || digits.length > 309 || !Number.isFinite(Number(literal.replace(",", ".")))) return original
  const mark = original.includes(",") ? "," : original.includes(".") ? "." : decimal
  const places = fraction.length + (modifiers.altKey ? 1 : 0)
  const magnitude = BigInt(digits) * (modifiers.altKey ? 10n : 1n)
  const delta = BigInt(steps) * (modifiers.shiftKey ? 10n : 1n)
  if (sign === "-") {
    // Negative number: dragging right increases toward zero (-5 -> -4 -> 0 -> 1).
    const moved = -magnitude + delta
    const neg = moved < 0n
    const absMoved = neg ? -moved : moved
    const next = String(absMoved).padStart(places + 1, "0")
    const mantissa = places ? `${next.slice(0, -places)}.${next.slice(-places)}` : next
    return (neg ? "-" : "") + localizeNumberText(mantissa, mark) + exponent
  }
  const moved = magnitude + delta
  const next = String(moved < 0n ? 0n : moved).padStart(places + 1, "0")
  const mantissa = places ? `${next.slice(0, -places)}.${next.slice(-places)}` : next
  return localizeNumberText(mantissa, mark) + exponent
}
