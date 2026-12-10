import { expect, it } from "vitest"
import { graphBounds, graphPosition } from "../../lib/notebook/graph-scale"

it.each([
  [1e20, 1e20],
  [-1e308, 1e308],
  [Number.MAX_VALUE, Number.MAX_VALUE],
  [0, 0],
])("keeps graph bounds and positions finite for %s to %s", (lo, hi) => {
  const [min, max] = graphBounds(lo, hi)
  expect(Number.isFinite(min) && Number.isFinite(max) && min < max).toBe(true)
  for (const value of [lo, hi, 0]) expect(Number.isFinite(graphPosition(value, min, max))).toBe(true)
})
it("centers zero across an extreme symmetric range", () => {
  const [min, max] = graphBounds(-1e308, 1e308)
  expect(graphPosition(0, min, max)).toBe(0.5)
})
