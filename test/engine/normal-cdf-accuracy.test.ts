import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { loose } from "../support/loose"

function cdf(expression: string): number {
  const result = evaluateExpression(expression)
  expect(result.type, String(result.value)).toBe("number")
  return loose(result.value)
}

describe("normal distribution CDF", () => {
  it("resolves values between table entries", () => {
    expect(cdf("normal().cdf(0.004)")).toBeCloseTo(0.5015957648631832, 7)
    expect(cdf("normal().cdf(0)")).toBe(0.5)
    expect(cdf("normal().cdf(-0.000000001)")).toBeLessThan(0.5)
    expect(cdf("normal().cdf(0.000000001)")).toBeGreaterThan(0.5)
  })
  it.each([
    [-1, 0.15865525393145707],
    [-5, 2.866515718791933e-7],
    [-8, 6.220960574271785e-16],
    [-10, 7.619853024160527e-24],
  ])("preserves the lower tail at z=%s", (z, expected) => {
    expect(cdf(`normal().cdf(${z})`) / expected).toBeCloseTo(1, 6)
  })
  it("is symmetric and respects location and scale", () => {
    expect(cdf("normal().cdf(1.234)") + cdf("normal().cdf(-1.234)")).toBeCloseTo(1, 14)
    expect(cdf("normal(10, 2).cdf(12.468)")).toBeCloseTo(cdf("normal().cdf(1.234)"), 14)
  })
})
