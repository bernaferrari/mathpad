import { localizeNumberText, type DecimalMark } from "./locale"

/**
 * The exact value a number scrub lands on, shared by the editor and the
 * landing preview. Whole numbers use BigInt math so dragging even huge values
 * never rounds; decimal steps follow the typed precision (one decimal places
 * in tenths). Shift steps ten times faster, Alt ten times finer — revealing
 * one more digit. The result clamps at zero and is written with the decimal
 * mark the number itself uses (falling back to the notebook's preference).
 * Six horizontal pixels are one step.
 */
export function scrubbedNumber(
  original: string,
  dx: number,
  modifiers: { altKey: boolean; shiftKey: boolean },
  decimal: DecimalMark,
): string {
  // The complete typed spelling with its digit grouping removed is the value;
  // the underscores themselves are never significant.
  const literal = original.replaceAll("_", "")
  const initial = Number.parseFloat(literal.replace(",", "."))
  if (!Number.isFinite(initial)) return original
  const mark: DecimalMark = original.includes(",") ? "," : original.includes(".") ? "." : decimal
  const decimals = literal.split(/[.,]/)[1]?.length ?? 0
  const baseStep = decimals === 0 ? 1 : 10 ** -Math.min(decimals, 1)
  const whole = /^\d{1,309}$/.test(literal) ? BigInt(literal) : undefined
  const steps = Math.round(dx / 6)
  // Back at the origin the original spelling survives untouched.
  if (steps === 0) return original
  let nextText: string
  if (whole !== undefined) {
    const scale = modifiers.altKey ? 10n : 1n
    const delta = BigInt(steps) * (modifiers.shiftKey ? 10n : 1n)
    const scaled = whole * scale + delta
    const next = scaled < 0n ? 0n : scaled
    nextText = modifiers.altKey ? `${next / 10n}.${next % 10n}` : String(next)
  } else {
    const step = (baseStep * (modifiers.shiftKey ? 10 : 1)) / (modifiers.altKey ? 10 : 1)
    const next = Math.max(0, initial + steps * step)
    const shownDecimals = modifiers.altKey ? decimals + 1 : decimals
    nextText = next.toFixed(Math.min(shownDecimals, 6))
  }
  return localizeNumberText(nextText, mark)
}
