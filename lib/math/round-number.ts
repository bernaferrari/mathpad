/** A number inside a written answer (`x < 1.4142`), and whether printing it lost digits. */
export function roundedNumber(value: number): { text: string; rounded: boolean } {
  const clean = Number.isSafeInteger(value) ? value : Number(value.toPrecision(12))
  const size = Math.abs(clean)
  const shown =
    Number.isInteger(clean) || size >= 1e15 || size < 1e-6
      ? clean
      : size >= 0.01
        ? Number(clean.toFixed(4))
        : Number(clean.toPrecision(4))
  return { text: String(Object.is(shown, -0) ? 0 : shown).replace("-", "−"), rounded: shown !== clean }
}
