import { describe, expect, it } from "vitest"
import { evaluateExpression } from "@/lib/calculator"
import { compensatedSum, mean } from "@/lib/math/statistics"

const f = { f: { name: "f", params: ["x"], body: "x^2 - 5x + 6" } }
const value = (expr: string) => evaluateExpression(expr, {}, false, f as never).value

describe("numeric calculus reports only the digits it verified", () => {
  it("derivatives of a polynomial come out exact", () => {
    expect(value("deriv(f, 4)")).toBe(3)
    expect(value("deriv(f, 1)")).toBe(-3)
    expect(value("deriv(sin, 0)")).toBe(1)
    expect(value("deriv(sqrt, 4)")).toBe(0.25)
  })
  it("a stationary point is exactly zero", () => {
    expect(value("deriv(f, 2.5)")).toBe(0)
    expect(value("deriv(cos, 0)")).toBe(0)
  })
  it("integrals come out clean, and cancel to zero", () => {
    expect(value("integrate(f, 0, 3)")).toBe(4.5)
    expect(value("integrate(sin, 0, pi)")).toBe(2)
    expect(value("integrate(sin, 0, 2*pi)")).toBe(0)
  })
  it("still keeps real precision", () => {
    expect(value("deriv(exp, 1)") as number).toBeCloseTo(Math.E, 9)
    expect(value("integrate(sqrt, 0, 1)") as number).toBeCloseTo(2 / 3, 11)
    expect(value("deriv(f, 2.5001)") as number).toBeCloseTo(0.0002, 11)
  })
})

describe("typed decimals add and average exactly", () => {
  const trials = [9.78, 9.84, 9.81, 9.79, 9.83]
  it("mean of lab trials is the decimal you'd write down", () => {
    expect(mean(trials)).toBe(9.81)
    expect(value("mean([9.78, 9.84, 9.81, 9.79, 9.83])")).toBe(9.81)
    expect(value("abs(mean([9.78, 9.84, 9.81, 9.79, 9.83]) - 9.81)")).toBe(0)
  })
  it("sums of money don't drift", () => {
    expect(compensatedSum([0.1, 0.2])).toBe(0.3)
    expect(compensatedSum([14.5, 14.5, 14.5])).toBe(43.5)
  })
  it("non-decimal values still sum as before", () => {
    expect(compensatedSum([1 / 3, 1 / 3, 1 / 3])).toBeCloseTo(1, 15)
    expect(mean([1e300, 1e300])).toBe(1e300)
  })
})
