import { expect, it, vi } from "vitest"
import { cachedSparkline, dependencyKey, sparkline, sparklineBudget } from "../../lib/notebook/sparkline"
import { sampleGraphGrid } from "../../lib/notebook/graph-samples"
import { ExecutionBudget } from "../../lib/math/limits"

it.each(["1e20", "1e308 * sin(x)"])("draws finite coordinates for %s", (body) => {
  using clock = vi.spyOn(Date, "now")
  clock.mockReturnValue(0)
  const result = sparkline("large", {}, { large: { name: "large", params: ["x"], body } })
  expect(result).not.toBeNull()
  expect(result!.path).not.toMatch(/NaN|Infinity/)
})
it("keeps a full-width preview when a slow first grid uses the refinement window", () => {
  let now = 0
  using clock = vi.spyOn(Date, "now")
  clock.mockImplementation(() => now)
  const grid = sampleGraphGrid(
    -5,
    5,
    48,
    (x) => {
      now += 100
      return x
    },
    sparklineBudget(),
  )
  expect(grid[0]).toBe(-5)
  expect(grid.at(-1)).toBe(5)
  expect(grid.length).toBeLessThan(49)
})
it("follows function aliases when invalidating graph dependencies", () => {
  const functions = {
    outer: { name: "outer", params: ["x"], body: "alias(x)" },
    inner: { name: "inner", params: ["x"], body: "x" },
  }
  const variables = { alias: { __customFn: "inner" } }
  const before = dependencyKey("outer", variables, functions)
  functions.inner.body = "x^2"
  expect(dependencyKey("outer", variables, functions)).not.toBe(before)
})
it("records repeated dependencies once and ignores quoted names", () => {
  const functions = { f: { name: "f", params: ["x"], body: 'a + a + a + len("ignored") + x' } }
  const key = dependencyKey("f", { a: "x".repeat(1000), ignored: 1 }, functions)
  expect(key.length).toBeLessThan(1200)
  expect(dependencyKey("f", { a: "x".repeat(1000), ignored: 2 }, functions)).toBe(key)
})
it("bounds dependency keys before retaining oversized cache entries", () => {
  expect(() =>
    dependencyKey("f", { a: "x".repeat(200_000) }, { f: { name: "f", params: ["x"], body: "a + x" } }),
  ).toThrow(/too large/)
})
it("does not cache failures caused by an exhausted shared budget", () => {
  const functions = { limited: { name: "limited", params: ["x"], body: "x^2" } }
  expect(cachedSparkline("limited", {}, functions, new ExecutionBudget(0))).toBeNull()
  expect(cachedSparkline("limited", {}, functions)).not.toBeNull()
})
it("does not treat inherited JavaScript names as notebook functions", () => {
  const functions = { f: { name: "f", params: ["x"], body: "toString(x)" } }
  expect(() => dependencyKey("f", {}, functions)).not.toThrow()
})
