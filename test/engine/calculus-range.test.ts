import { describe, expect, it } from "vitest"
import { derivative, integral } from "../../lib/math/calculus"
import { evaluateExpression } from "../../lib/calculator"
import { loose } from "../support/loose"

describe("calculus with large finite values", () => {
  it("integrates a finite constant without overflowing intermediate sums", () => {
    expect(integral(() => 1e308, 0, 1) / 1e308).toBeCloseTo(1, 10)
    expect(integral(() => Number.MAX_VALUE, 0, 1) / Number.MAX_VALUE).toBeCloseTo(1, 10)
  })

  it("reports unresolved slopes when every numeric probe rounds to the same nonzero value", () => {
    expect(() => derivative((x) => 1e20 + Math.sin(x), 0)).toThrow(/precision/i)
    const functions = { f: { name: "f", params: ["x"], body: "10^20 + sin(x)" } }
    expect(evaluateExpression("deriv(f, 0)", {}, false, functions)).toMatchObject({
      type: "error",
      value: expect.stringMatching(/precision/i),
    })
    expect(evaluateExpression("deriv(1e308, 1)")).toMatchObject({ type: "number", value: 0 })
  })

  it("integrates a large function with a corner", () => {
    expect(integral((x) => 1e308 * Math.abs(x - 0.3), 0, 1) / 1e308).toBeCloseTo(0.29, 9)
  })

  it("keeps tiny representable constants", () => {
    expect(integral(() => Number.MIN_VALUE, 0, 1)).toBe(Number.MIN_VALUE)
  })

  it("integrates across finite bounds whose difference overflows", () => {
    expect(integral(() => 1e-308, -1e308, 1e308)).toBeCloseTo(2, 10)
    expect(integral(() => 1e-308, 1e308, -1e308)).toBeCloseTo(-2, 10)
  })

  it("exposes the corrected results through notebook expressions", () => {
    const area = evaluateExpression("integrate(1e308 + 0*x, 0, 1)")
    expect(area.type).not.toBe("error")
    expect(loose(area.value) / 1e308).toBeCloseTo(1, 10)
    const slope = evaluateExpression("deriv(1e308 + 0*x, 1)")
    expect(slope.type).not.toBe("error")
    expect(slope.value).toBe(0)
  })
})
