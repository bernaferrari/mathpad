import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../../lib/calculator"
import { formatValue } from "../../../lib/notebook/format"
import { getNumberStyle, setNumberStyle } from "../../../lib/notebook/locale"
import { loose } from "../../support/loose"

describe("math review regressions", () => {
  it("combines literal decimal coefficients before classifying equations", () => {
    expect(evaluateExpression('solve("0.1*x+0.2*x=0.3*x+1")').value).toContain("No solution")
    expect(evaluateExpression('solve("x+0.1+0.2=x+0.3")').value).toContain("Every value")
    expect(evaluateExpression('solve("0.1*x+0.2*x=0.3*x")').value).toContain("Every value")
    expect(evaluateExpression('solve("0.1*x+0.2*x=0.30000000000000001*x+1")').value).toBe(-1e17)
  })
  it("derives infinite limits from growth and bounds across scales", () => {
    for (const expr of ["exp(-x)", "1/exp(x)", "atan(x)/x", "log(x)/x", "x^(-1)"])
      expect(evaluateExpression(`limit(${expr},x,infinity)`).value).toBe(0)
    expect(evaluateExpression("limit((x^3-x^3+x)/x,x,infinity)").value).toBe(1)
    expect(evaluateExpression("limit((0.1*x^4+0.2*x^4-0.3*x^4+x)/x,x,infinity)").value).toBe(1)
    expect(evaluateExpression("limit((0.1*x^4+0.2*x^4-0.30000000000000001*x^4+x)/x,x,infinity)").value).toBe("-∞")
    expect(evaluateExpression("limit((0.1*x^100+0.2*x^100-0.3*x^100+x)/x,x,infinity)").type).toBe("error")
    expect(evaluateExpression("limit(pi,x,infinity)").value).toBe(Math.PI)
    expect(evaluateExpression("limit(e,x,infinity)").value).toBe(Math.E)
    expect(evaluateExpression("limit(2*sin(x)/x,x,infinity)").value).toBe(0)
    expect(evaluateExpression("limit(1/sqrt(x^2+1),x,-infinity)").value).toBe(0)
    expect(evaluateExpression("limit(cos(x/1e20),x,infinity)").type).toBe("error")
    expect(evaluateExpression("limit(1e50*sin(x/1e50),x,infinity)").type).toBe("error")
    expect(loose(evaluateExpression("limit(1e50*atan(x/1e50),x,infinity)").value) / 1e50).toBeCloseTo(Math.PI / 2)
    expect(evaluateExpression("limit(100000*x/sqrt(x^2+1e20),x,infinity)").value).toBe(100000)
  })
  it("keeps small changes visible next to a large baseline in notebook calculations", () => {
    expect(evaluateExpression("deriv(1e10 + x, 0)")).toMatchObject({ type: "number", value: 1 })
    const area = evaluateExpression("integrate(1e8 * x + 0.0001, -1, 1)")
    expect(area.type).toBe("number")
    expect(loose(area.value) / 0.0002).toBeCloseTo(1, 3)
  })
  it.each(["deriv(1e-9*abs(x),0)", "deriv(1+1e-9*abs(x),0)", "deriv(1+1e-12*abs(x),0)"])(
    "rejects a small but genuine corner: %s",
    (source) => {
      expect(evaluateExpression(source).type).toBe("error")
    },
  )
  it("never accepts a false small-amplitude derivative", () => {
    const result = evaluateExpression("deriv(1e-12*sin(1e6*x),0)")
    if (result.type !== "error") expect(loose(result.value) / 1e-6).toBeCloseTo(1, 5)
  })
  it("keeps valid derivatives at smooth stationary points", () => {
    expect(evaluateExpression("deriv(cos,0)").value).toBeCloseTo(0, 9)
    expect(evaluateExpression("deriv(1e-9*x^2,0)").value).toBeCloseTo(0, 15)
    expect(evaluateExpression("deriv(x^5,0)").value).toBeCloseTo(0, 20)
    const smallSlope = evaluateExpression("deriv(1e-20*x + x^5,0)")
    expect(smallSlope.type).not.toBe("error")
    expect(loose(smallSlope.value) / 1e-20).toBeCloseTo(1, 5)
  })
  it("keeps accurate integration when the result has a small scale", () => {
    const result = evaluateExpression("integrate(1e-12*x^4,0,1)")
    expect(result.type).not.toBe("error")
    expect(loose(result.value) / 2e-13).toBeCloseTo(1, 8)
  })
  it.each([
    ["integrate(abs(x),-1,1)", 1],
    ["integrate(abs(x-0.123),-1,1)", 1.015129],
    ["integrate(sqrt(x),0,1)", 2 / 3],
    ["integrate(sqrt(x),1,0)", -2 / 3],
    ["integrate(1e-12*sqrt(x),0,1)", 2e-12 / 3],
  ])("integrates nonsmooth endpoints and corners: %s", (source, expected) => {
    const result = evaluateExpression(source as string)
    expect(result.type, String(result.value)).not.toBe("error")
    expect(loose(result.value) / Number(expected)).toBeCloseTo(1, 8)
  })
  it.each(["integrate(cos(2*pi*95904*x),0,1)", "integrate(1e-12*cos(4000*x),0,1)"])(
    "does not accept aliased quadrature: %s",
    (source) => {
      const result = evaluateExpression(source)
      const exact = source.includes("95904") ? 0 : (1e-12 * Math.sin(4000)) / 4000
      if (result.type !== "error")
        expect(Math.abs(loose(result.value) - exact)).toBeLessThan(source.includes("95904") ? 1e-8 : 1e-20)
    },
  )
  it("handles invertible matrices with differently scaled columns", () => {
    expect(evaluateExpression("det([[1e-30,1],[0,1e30]])").value).toBeCloseTo(1, 12)
    const result = evaluateExpression("inv([[1e-30,1],[0,1e30]])")
    expect(result.type).not.toBe("error")
    expect(loose(result.value)[0][0] / 1e30).toBeCloseTo(1, 12)
    expect(loose(result.value)[0][1]).toBeCloseTo(-1, 12)
    expect(loose(result.value)[1][1] / 1e-30).toBeCloseTo(1, 12)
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
  it.each([1e-15, 1e-17])("computes payments accurately with tiny interest rates %s", (rate) => {
    const result = evaluateExpression(`pmt(${rate},360,100000)`)
    expect(result.type).not.toBe("error")
    expect(result.value).toBeCloseTo(-277.7777777778, 8)
  })
  it("preserves ordinary payment and unit-aware summation behavior", () => {
    expect(evaluateExpression("pmt(0.005,360,100000)").value).toBeCloseTo(-599.55052515275, 8)
    const total = evaluateExpression("sum([1 km,500 m])")
    expect(total.type).toBe("quantity")
    expect(loose(total.value).val).toBeCloseTo(1.5, 12)
  })
  it("preserves small terms in a sum of large cancelling terms", () => {
    expect(evaluateExpression("sum([10000000000000000,1,-10000000000000000])").value).toBe(1)
    expect(loose(evaluateExpression("sum([1e308,1e308,-1e308])").value) / 1e308).toBeCloseTo(1, 12)
    expect(loose(evaluateExpression("avg([1e308,1e308])").value) / 1e308).toBeCloseTo(1, 12)
  })
  it("shows enough digits to distinguish nearby numerical roots", () => {
    const roots = evaluateExpression('solve("x^2 - 2.00003*x + 1.0000300002 = 0")')
    expect(roots.type).not.toBe("error")
    expect(formatValue(roots.value)).toBe("[1.00001, 1.00002]")
    expect(formatValue([1, 2, 3])).toBe("[1, 2, 3]")
  })
  it("distinguishes nearby roots in comma locales and at scientific scales", () => {
    const previous = getNumberStyle()
    try {
      setNumberStyle({ locale: "de-DE", decimal: "," })
      expect(formatValue([1.00000999998, 1.00002000002])).toBe("[1,00001; 1,00002]")
      setNumberStyle({ locale: "en-US", decimal: "." })
      for (const values of [
        [1e20, 1e20 + 16384],
        [1e-6, 1e-6 + Number.EPSILON * 1e-6],
      ]) {
        const rendered = formatValue(values).slice(1, -1).split(", ")
        expect(rendered).toHaveLength(2)
        expect(rendered[0]).not.toBe(rendered[1])
      }
    } finally {
      setNumberStyle(previous)
    }
  })
})
