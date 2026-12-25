/** Pad in normalized coordinates: a finite range may have an infinite difference. */
export function graphBounds(lo: number, hi: number): [number, number] {
  const scale = Math.max(Math.abs(lo), Math.abs(hi)) || 1
  let min = lo / scale,
    max = hi / scale
  if (min === max) {
    min -= 0.1
    max += 0.1
  }
  const pad = (max - min) * 0.12
  return [
    Math.min(0, Math.max(-Number.MAX_VALUE, (min - pad) * scale)),
    Math.max(0, Math.min(Number.MAX_VALUE, (max + pad) * scale)),
  ]
}

/**
 * `x^3 - 2x` reaches ±980 at x = ±10, which squashes its turning points into a
 * flat line. When every turning point fits near the axis, let the steep ends
 * leave the frame, as on squared paper.
 */
export function keepFeaturesReadable(
  [min, max]: [number, number],
  features: { kind: string; y: number }[],
  reach: number,
): [number, number] {
  const turns = features.filter((f) => f.kind === "max" || f.kind === "min")
  if (!turns.length || features.some((f) => Math.abs(f.y) > reach * 0.8)) return [min, max]
  return [Math.max(min, -reach), Math.min(max, reach)]
}

export function graphPosition(value: number, min: number, max: number): number {
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1
  return (value / scale - min / scale) / (max / scale - min / scale)
}
