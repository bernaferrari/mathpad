import type { ExecutionBudget } from "../math/limits"

/** Cover the whole domain first. If a refinement times out, keep the last complete grid. */
export function sampleGraphGrid(
  min: number,
  max: number,
  intervals: 48 | 160,
  sample: (x: number) => number | null,
  budget: ExecutionBudget,
): (number | null)[] {
  let grid: (number | null)[] = []
  const first = intervals === 160 ? 10 : 3
  for (let count = first; count <= intervals; count *= 2) {
    // Spend extra time on a slow device only to obtain the first usable curve.
    if (grid.length && Date.now() - budget.started >= 250) break
    const next: (number | null)[] = []
    for (let i = 0; i <= count; i++) {
      if (grid.length && i % 2 === 0) {
        next.push(grid[i / 2])
        continue
      }
      if (budget.expired) return grid
      const fraction = i / count
      const x =
        i === count
          ? max
          : Number.isFinite(max - min)
            ? min + (max - min) * fraction
            : min * (1 - fraction) + max * fraction
      next.push(sample(x))
      if (budget.exhausted) return grid
    }
    grid = next
  }
  return grid
}
