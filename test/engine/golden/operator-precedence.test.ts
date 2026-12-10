/**
 * Golden suite — correctness regressions that previously produced
 * confidently wrong numbers. A wrong answer with a plausible label is worse
 * than an error, so unknown inputs must surface as `type: "error"`.
 */
import { describe, expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../../lib/calculator"

function res(expr: string, vars: Record<string, unknown> = {}) {
  return evaluateExpression(expr, vars as any)
}

function ev(expr: string, vars: Record<string, unknown> = {}) {
  return res(expr, vars).value
}

describe("golden native — exponent associativity", () => {
  it("^ is right-associative", () => {
    expect(ev("2^3^2")).toBe(512)
    expect(ev("2^2^3")).toBe(256)
  })

  it("^ still binds tighter than * and /", () => {
    expect(ev("2 * 3^2")).toBe(18)
    expect(ev("2^3 * 2")).toBe(16)
    expect(ev("(2^3)^2")).toBe(64)
  })
})

describe("golden native — unary minus", () => {
  it("binds looser than ^", () => {
    expect(ev("-2^2")).toBe(-4)
    expect(ev("-x^2", { x: 3 })).toBe(-9)
  })

  it("parenthesized negatives and negative exponents", () => {
    expect(ev("(-2)^2")).toBe(4)
    expect(ev("2^-1")).toBe(0.5)
    expect(ev("2^-2^2")).toBeCloseTo(1 / 16)
  })

  it("plain negation still works", () => {
    expect(ev("-3 + 5")).toBe(2)
    expect(ev("3 * -2")).toBe(-6)
    expect(ev("--4")).toBe(4)
  })
})

describe("golden native — undefined variables", () => {
  it("errors instead of silently using 0", () => {
    const r = res("y + 1")
    expect(r.type).toBe("error")
    expect(String(r.value)).toMatch(/y/)
  })

  it("defined variables still resolve", () => {
    expect(ev("y + 1", { y: 4 })).toBe(5)
  })

  it("user variables shadow unit names", () => {
    expect(ev("g * 2", { g: 9.8 })).toBeCloseTo(19.6)
    expect(ev("m + 1", { m: 5 })).toBe(6)
  })

  it("named constants are not mistaken for units", () => {
    expect(ev("G")).toBeCloseTo(6.6743e-11)
  })

  it("function parameters resolve inside bodies", () => {
    const { variables } = parseDocument(`
      f(x) = x^2 + 1
      out = f(3)
    `)
    expect(variables.out).toBe(10)
  })
})

describe("golden native — unit conversion aliases", () => {
  const cases: [string, number, string][] = [
    ["1 mile in km", 1.609344, "km"],
    ["5 km in miles", 3.10686, "miles"],
    ["5 km in mi", 3.10686, "mi"],
    ["1 hour in minutes", 60, "minutes"],
    ["90 minutes in hours", 1.5, "hours"],
    ["2 days in hours", 48, "hours"],
    ["12 inches in feet", 1, "feet"],
    ["3 feet in inches", 36, "inches"],
    ["1 kilogram in pounds", 2.20462, "pounds"],
    ["500 grams in kg", 0.5, "kg"],
    ["100 meters in km", 0.1, "km"],
    ["30 seconds in min", 0.5, "min"],
  ]

  it.each(cases)("%s", (expr, value, unit) => {
    const r = res(expr)
    expect(r.type).toBe("number")
    expect(r.value).toBeCloseTo(value, 4)
    expect(r.unit).toBe(unit)
  })

  it("temperature conversions", () => {
    expect(ev("100 C in F")).toBeCloseTo(212)
    expect(ev("32 fahrenheit in celsius")).toBeCloseTo(0)
  })

  it("currency conversion uses exchange rates, not identity", () => {
    const r = res("100 USD in EUR")
    expect(r.type).toBe("number")
    expect(r.value).not.toBe(100)
    expect(r.value).toBeCloseTo(92)
  })

  it("unknown units error instead of returning the input", () => {
    expect(res("5 km in blargs").type).toBe("error")
    expect(res("5 blargs in km").type).toBe("error")
  })

  it("incompatible dimensions error", () => {
    expect(res("5 km in kg").type).toBe("error")
    expect(res("1 hour in miles").type).toBe("error")
  })
})
