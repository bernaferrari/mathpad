import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../../lib/calculator"

function solve(eq: string) {
  return evaluateExpression(`solve("${eq}", x)`)
}
function formulas(eq: string) {
  const result = solve(eq)
  expect(result.type, String(result.value)).toBe("string")
  return String(result.value).split(", ")
}

describe("real solution families", () => {
  it.each(["sin", "cos", "tan"])("recovers every %s family after scaling and shifting", (name) => {
    const equation = `${name}(2*x-1)=a`
    const branches = formulas(equation)
    expect(branches).toHaveLength(name === "tan" ? 1 : 2)
    const notice = solve(equation).notice
    expect(notice).toContain("k is any integer")
    if (name !== "tan") expect(notice).toContain("−1 ≤ a ≤ 1")
    for (const a of [-0.5, 0, 0.7]) {
      const roots = new Set<number>()
      for (const k of [-2, -1, 0, 1, 2])
        for (const formula of branches) {
          const x = Number(evaluateExpression(formula, { a, k }).value)
          expect(Math[name as "sin" | "cos" | "tan"](2 * x - 1), formula).toBeCloseTo(a, 8)
          roots.add(x)
        }
      expect(roots.size).toBe(branches.length * 5)
    }
  })

  it("avoids capture and collapses coincident families", () => {
    expect(evaluateExpression("solve(sin(x)=a,x)", { k: 4 }).notice).toContain("k1 is any integer")
    expect(solve("sin(x+k)=a").notice).toContain("k1 is any integer")
    expect(formulas("cos(x-a)=1")).toHaveLength(1)
    expect(formulas("sin(x-a)=-1")).toHaveLength(1)
  })

  it("distinguishes the signs and parity of a parameter exponent", () => {
    expect(formulas("x^n=4")).toHaveLength(2)
    expect(solve("x^n=4").notice).toMatch(/even/)
    expect(solve("x^n=-8").notice).toMatch(/odd/)
    expect(formulas("x^n=-8").map((f) => evaluateExpression(f, { n: 3 }).value)).toEqual([-2])
    expect(solve("x^n=0").notice).toContain("n > 0")
    expect(solve("x^n=0").value).toBe("0")
    expect(solve("x^n=1").notice).toContain("n = 0")
    expect(solve("x^n=y").notice).toContain("y < 0")
  })

  it("states the discriminant and leading coefficient restrictions", () => {
    const result = solve("a*x^2+b*x+c=0")
    expect(result.notice).toContain("a ≠ 0")
    expect(result.notice).toMatch(/b\^2.*≥ 0/)
    expect(solve("x^2 + a - a + 1=0").type).toBe("error")
  })

  it("solves a product factor by factor, keeping only real solutions", () => {
    expect(formulas("(x-a)*(x-b)*(x-c)=0").sort()).toEqual(["a", "b", "c"])
    expect(formulas("(x-a)^2*(x-b)*(x-a)=0").sort()).toEqual(["a", "b"])
    expect(formulas("(x-a)*(x^2+1)=0")).toEqual(["a"])
    expect(formulas("(x-a)*(x^2+x+1)=0")).toEqual(["a"])
    expect(formulas("(x-a)*(x^2-b)=0")).toHaveLength(3)
    expect(solve("(x-a)*(x^2-b)=0").notice).toContain("b ≥ 0")
  })

  it("reduces sparse higher powers and recovers repeated roots", () => {
    expect(formulas("x^2+2*a*x+a^2=0")).toEqual(["-a"])
    expect(formulas("x^4-a*x^2=0").sort()).toEqual(["-sqrt(a)", "0", "sqrt(a)"])
    const roots = formulas("x^4-5*x^2+a=0")
      .map((f) => Number(evaluateExpression(f, { a: 4 }).value))
      .sort((x, y) => x - y)
    expect(roots).toEqual([-2, -1, 1, 2])
  })

  it("discards only the impossible sibling of a reciprocal or exponential", () => {
    expect(formulas("(1/(x-a)-1)^2=1")).toEqual(["0.5 + a"])
    const roots = formulas("(exp(x-a)-1)^2=2")
    expect(roots).toHaveLength(1)
    expect(evaluateExpression(roots[0], { a: 2 }).value).toBeCloseTo(Math.log(1 + Math.SQRT2) + 2)
  })

  it("rejects unsupported factors instead of silently losing their branches", () => {
    expect(solve("(x-a)*(x^3+x+1)=0").type).toBe("error")
  })

  it("keeps all constraints when nested branches exceed ten rows", () => {
    const result = solve("abs(abs(abs(x-a)-b)-c)=d")
    expect(formulas("abs(abs(abs(x-a)-b)-c)=d")).toHaveLength(8)
    expect(result.notice).not.toContain("Check the conditions")
    expect(result.notice).toContain("d ≥ 0")
    expect(result.steps?.length).toBeGreaterThan(10)
  })
})
