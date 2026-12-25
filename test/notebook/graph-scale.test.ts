import { describe, expect, it } from "vitest"
import { graphBounds, graphPosition, keepFeaturesReadable } from "../../lib/notebook/graph-scale"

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

describe("turning points stay readable", () => {
  it("lets steep ends leave the frame only when every feature fits", () => {
    const turns = [
      { kind: "max", y: 1.1 },
      { kind: "min", y: -1.1 },
      { kind: "root", y: 0 },
    ]
    expect(keepFeaturesReadable([-1000, 1000], turns, 7.5)).toEqual([-7.5, 7.5])
    expect(keepFeaturesReadable([-2, 2], turns, 7.5)).toEqual([-2, 2])
    expect(keepFeaturesReadable([-1000, 1000], [...turns, { kind: "max", y: 40 }], 7.5)).toEqual([-1000, 1000])
    expect(keepFeaturesReadable([-1000, 1000], [{ kind: "root", y: 0 }], 7.5)).toEqual([-1000, 1000])
  })
})
