import {describe, expect, it} from "vitest"
import {evaluateExpression} from "../lib/calculator"

describe("math review regressions", () => {
  it("rejects a small but genuine corner", () => {
    expect(evaluateExpression("deriv(1e-9*abs(x),0)").type).toBe("error")
  })
  it("never accepts a false small-amplitude derivative", () => {
    const result = evaluateExpression("deriv(1e-12*sin(1e6*x),0)")
    if (result.type !== "error") expect(result.value / 1e-6).toBeCloseTo(1, 5)
  })
  it.each(["integrate(cos(2*pi*95904*x),0,1)", "integrate(1e-12*cos(4000*x),0,1)"])("does not accept aliased quadrature: %s", source => {
    const result = evaluateExpression(source)
    const exact = source.includes("95904") ? 0 : 1e-12 * Math.sin(4000) / 4000
    if (result.type !== "error") expect(Math.abs(result.value - exact)).toBeLessThan(source.includes("95904") ? 1e-8 : 1e-20)
  })
  it("handles invertible matrices with differently scaled columns", () => {
    expect(evaluateExpression("det([[1e-30,1],[0,1e30]])").value).toBeCloseTo(1, 12)
    const result = evaluateExpression("inv([[1e-30,1],[0,1e30]])")
    expect(result.type).not.toBe("error")
    expect(result.value[0][0] / 1e30).toBeCloseTo(1, 12)
    expect(result.value[0][1]).toBeCloseTo(-1, 12)
    expect(result.value[1][1] / 1e-30).toBeCloseTo(1, 12)
  })
  it("does not overflow an intermediate determinant when the answer is finite", () => {
    const result = evaluateExpression("det([[1e200,0,0,0],[0,1e200,0,0],[0,0,1e-200,0],[0,0,0,1e-200]])")
    expect(result.type).not.toBe("error")
    expect(result.value).toBeCloseTo(1, 12)
  })
  it("limits the product dimensions before allocating the result", () => {
    expect(evaluateExpression("ones(300,1)*ones(1,300)").type).toBe("error")
    expect(evaluateExpression("ones(200,1)*ones(1,200)").type).not.toBe("error")
  })
  it.each([1e-15, 1e-17])("computes payments accurately with tiny interest rates %s", rate => {
    const result = evaluateExpression(`pmt(${rate},360,100000)`)
    expect(result.type).not.toBe("error")
    expect(result.value).toBeCloseTo(-277.7777777778, 8)
  })
  it("preserves small terms in a sum of large cancelling terms", () => {
    expect(evaluateExpression("sum([10000000000000000,1,-10000000000000000])").value).toBe(1)
  })
})
