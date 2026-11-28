import { describe, it, expect } from "vitest"
import { evaluateExpression } from "../lib/calculator"
import { explainLine } from "../lib/notebook/explain"
import { typesetLine } from "../lib/notebook/mathml"
import { toLatex } from "../lib/notebook/latex"

const ev = (src: string, vars = {}): any => evaluateExpression(src, vars)

describe("symbolicSolve", () => {
  it("rearranges physics and algebra formulas", () => {
    expect(ev('solve("v = u + a * t", t)').value).toBe("(v - u) / a")
    expect(ev('solve("P * V = n * R * T", T)').value).toBe("P * V / (n * R)")
    expect(ev('solve("y = m * x + b", x)').value).toBe("(y - b) / m")
    expect(ev('solve("y = exp(k * t)", t)').value).toBe("ln(y) / k")
  })
  it("handles linear equations with multiple occurrences", () => {
    const r = ev('solve("a * x + b = c * x + d", x)')
    expect(r.type).toBe("string")
    // equivalent forms: -(b - d) / (a - c) or (d - b) / (a - c)
    expect(r.value.replace(/\s/g, "")).toMatch(/^\(d-b\)\/\(a-c\)$|^-\(b-d\)\/\(a-c\)$/)
  })
  it("handles powers with ± roots", () => {
    expect(ev('solve("F = G * m1 * m2 / r^2", r)').value).toBe("sqrt(G * m1 * m2 / F), -sqrt(G * m1 * m2 / F)")
    expect(ev('solve("A = pi * r^2", r)').value).toBe("sqrt(A / pi), -sqrt(A / pi)")
  })
  it("applies the quadratic formula for symbolic coefficients", () => {
    const r = ev('solve("a * x^2 + b * x + c = 0", x)')
    expect(r.type).toBe("string")
    expect(r.value).toContain("sqrt(b^2 - 4")
    expect(r.steps.length).toBeGreaterThanOrEqual(2)
    expect(r.steps.some((s: any) => s.description === "Apply quadratic formula")).toBe(true)
  })
  it("supports unquoted equations", () => {
    expect(ev("solve(v = u + a * t, t)").value).toBe("(v - u) / a")
  })
  it("keeps numeric solves completely unchanged", () => {
    expect(ev('solve("2x + 3 = 11")').value).toBe(4)
    expect(ev('solve("x^2 - 4 = 0")').value).toEqual([-2, 2])
  })
  it("handles unquoted numeric equations just like quoted ones", () => {
    expect(ev("solve(2x + 3 = 11, x)").value).toBe(4)
    expect(ev("solve(x^2 - 4 = 0)").value).toEqual([-2, 2])
  })
  it("records equation steps for work cards", () => {
    const r = ev('solve("v = u + a * t", t)')
    expect(r.stepEquations).toBe(true)
    expect(r.steps.length).toBeGreaterThanOrEqual(3)
    expect(r.steps.some((s: any) => s.description.includes("Subtract u"))).toBe(true)
    expect(r.steps.some((s: any) => s.description.includes("Divide both sides by a"))).toBe(true)
  })
})

describe("limit", () => {
  it("evaluates classic indeterminate limits", () => {
    expect(ev("limit(sin(x)/x, x, 0)").value).toBeCloseTo(1, 9)
    expect(ev("limit((1 - cos(x))/x^2, x, 0)").value).toBeCloseTo(0.5, 9)
    expect(ev("limit((x^2 - 1)/(x - 1), x, 1)").value).toBeCloseTo(2, 9)
  })
  it("compares degrees at infinity for rational functions", () => {
    expect(ev("limit((3x^2 + 1)/(2x^2 - 5), x, infinity)").value).toBeCloseTo(1.5, 9)
    expect(ev("limit(1/x, x, infinity)").value).toBe(0)
  })
  it("detects directional divergence", () => {
    expect(ev('limit(1/x, x, 0, "+")').value).toBe("∞")
    expect(ev('limit(1/x, x, 0, "-")').value).toBe("-∞")
  })
  it("throws when left and right limits differ", () => {
    expect(ev("limit(1/x, x, 0)").type).toBe("error")
    expect(ev("limit(1/x, x, 0)").value).toContain("does not exist")
    expect(ev("limit(abs(x)/x, x, 0)").type).toBe("error")
    expect(ev("limit(abs(x)/x, x, 0)").value).toContain("does not exist")
  })
  it("resolves piecewise-type jump functions directionally", () => {
    expect(ev('limit(abs(x)/x, x, 0, "+")').value).toBe(1)
    expect(ev('limit(abs(x)/x, x, 0, "-")').value).toBe(-1)
  })
  it("records steps", () => {
    const r = ev("limit(sin(x)/x, x, 0)")
    expect(r.steps.length).toBeGreaterThanOrEqual(2)
    expect(r.steps.some((s: any) => s.description.includes("L'Hôpital"))).toBe(true)
  })
})

describe("taylor", () => {
  it("expands standard series with exact rational coefficients", () => {
    expect(ev("taylor(sin(x), x, 0, 5)").value).toBe("x - x^3 / 6 + x^5 / 120")
    expect(ev("taylor(cos(x), x, 0, 4)").value).toBe("1 - x^2 / 2 + x^4 / 24")
    expect(ev("taylor(exp(x), x, 0, 4)").value).toBe("1 + x + x^2 / 2 + x^3 / 6 + x^4 / 24")
    expect(ev("taylor(ln(1 + x), x, 0, 4)").value).toBe("x - x^2 / 2 + x^3 / 3 - x^4 / 4")
  })
  it("handles non-zero centers", () => {
    const r = ev("taylor(exp(x), x, 1, 2)")
    expect(r.type).toBe("string")
    expect(r.value).toContain("(x - 1)")
  })
  it("rejects invalid orders", () => {
    expect(ev("taylor(sin(x), x, 0, 13)").type).toBe("error")
    expect(ev("taylor(sin(x), x, 0, 2.5)").type).toBe("error")
  })
  it("records term steps", () => {
    const r = ev("taylor(sin(x), x, 0, 5)")
    expect(r.steps.length).toBeGreaterThanOrEqual(3)
    expect(r.steps[r.steps.length - 1].description).toBe("Taylor polynomial")
  })
})

describe("grad", () => {
  it("computes partial derivatives component-wise", () => {
    const r = ev("grad(x^2 * y + sin(y), x, y)")
    expect(r.value).toEqual(["2x * y", "x^2 + cos(y)"])
    expect(ev("grad(x^2 + y^2 + z^2, [x, y, z])").value).toEqual(["2x", "2y", "2z"])
  })
})

describe("step-by-step work cards via explainLine", () => {
  const explain = (src: string) => {
    const expr = src.replace(/\s*=>\s*$/, "")
    const result = evaluateExpression(expr, {})
    return explainLine(src, {}, {}, result as any)
  }
  it("deriv produces rule-annotated steps", () => {
    const work = explain("deriv(sin(3x), x) =>")!
    expect(work).toBeTruthy()
    expect(work.steps.length).toBeGreaterThanOrEqual(2)
    expect(work.notes?.some((n) => n === "Chain rule")).toBe(true)
    const product = explain("deriv(x^2 * cos(x), x) =>")!
    expect(product.notes?.some((n) => n === "Product rule")).toBe(true)
  })
  it("integrate produces linearity and constant steps", () => {
    const work = explain("integrate(x^2 + sin(2x), x) =>")!
    expect(work).toBeTruthy()
    expect(work.steps.length).toBeGreaterThanOrEqual(3)
    expect(work.notes?.some((n) => n?.includes("Linearity"))).toBe(true)
    expect(work.notes?.some((n) => n?.includes("constant of integration"))).toBe(true)
  })
  it("limit, taylor, and solve produce rich work", () => {
    expect(explain("limit(sin(x)/x, x, 0) =>")!.steps.length).toBeGreaterThanOrEqual(2)
    expect(explain("taylor(sin(x), x, 0, 5) =>")!.steps.length).toBeGreaterThanOrEqual(3)
    const solveWork = explain('solve("v = u + a * t", t) =>')!
    expect(solveWork.steps.length).toBeGreaterThanOrEqual(3)
    expect(solveWork.equations).toBe(true)
  })
})

const tctx: any = { decimal: ".", variables: new Set<string>(), functions: new Set<string>() }

describe("mathml and latex rendering", () => {
  it("typesets limit with x → a under lim", () => {
    const ml = typesetLine("limit(sin(x)/x, x, 0) =>", tctx)!
    expect(ml.mathml).toContain("<mo>lim</mo>")
    expect(ml.mathml).toContain("→")
    const dir = typesetLine('limit(1/x, x, 0, "+") =>', tctx)!
    expect(dir.mathml).toContain("+")
    expect(dir.mathml).toContain("<msup>")
  })
  it("typesets grad as nabla", () => {
    expect(typesetLine("grad(x^2 * y, x, y) =>", tctx)!.mathml).toContain("∇")
  })
  it("emits latex for limit, grad, taylor", () => {
    expect(toLatex("limit(sin(x)/x, x, 0)")).toContain("\\lim_{x \\to 0}")
    expect(toLatex('limit(1/x, x, 0, "+")')).toContain("\\lim_{x \\to 0^{+}}")
    expect(toLatex("limit(1/x, x, infinity)")).toContain("\\infty")
    expect(toLatex("grad(x^2 * y, x, y)")).toContain("\\nabla")
    expect(toLatex("taylor(sin(x), x, 0, 5)")).toContain("\\operatorname{taylor}")
    expect(toLatex("taylor(sin(x), x, 0, 5)")).toContain(", x, 0, 5")
  })
})
