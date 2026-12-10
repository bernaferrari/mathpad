import { describe, it, expect } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"
import { typesetLine } from "../../lib/notebook/mathml"
import { toLatex } from "../../lib/notebook/latex"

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

it("preserves the sign change in the square root of a square", () => {
  expect(ev("simplify((x^2)^0.5)").value).toBe("abs(x)")
  expect(ev("simplify(sqrt(x^2))").value).toBe("abs(x)")
  const derivative = ev("deriv((x^2)^0.5, x)")
  expect(derivative.type).toBe("string")
  expect(ev(derivative.value, { x: -3 }).value).toBeCloseTo(-1)
  expect(ev(derivative.value, { x: 3 }).value).toBeCloseTo(1)
  expect(ev(derivative.value, { x: 0 }).type).toBe("error")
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
  it("treats a small nonzero numerator over zero as a pole", () => {
    const args = "(sin(x)+1e-10)/x, x, 0"
    expect(ev(`limit(${args})`).type).toBe("error")
    for (const [direction, expected] of [
      ["+", "∞"],
      ["-", "-∞"],
    ]) {
      const result = ev(`limit(${args}, "${direction}")`)
      expect(result.value).toBe(expected)
      expect(result.steps.map((step: { description: string }) => step.description).join(" ")).not.toContain("Hôpital")
    }
  })
  it("preserves the behavior of limits when the function is scaled down", () => {
    expect(ev("limit(0.000001*sin(x), x, infinity)").type).toBe("error")
    expect(ev("limit(0.000001*floor(x), x, 0)").type).toBe("error")
    expect(ev("limit(sin(x)/x, x, infinity)").value).toBe(0)
    expect(ev("limit(100000*x/sqrt(x^2+1e20), x, infinity)").value).not.toBe("∞")
  })
  it("retains small Taylor coefficients", () => {
    expect(ev("taylor(1e-13*x, x, 0, 1)").value).toBe("1e-13x")
  })
  it("rejects periodic functions sampled at recurring phases at infinity", () => {
    expect(ev("limit(cos(pi*x), x, infinity)").type).toBe("error")
    expect(ev("limit(cos(200*pi*x), x, -infinity)").type).toBe("error")
  })
  it("keeps small opposing one-sided limits distinct", () => {
    expect(ev("limit(0.00001*abs(x)/x, x, 0)").type).toBe("error")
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

describe("connected symbolic notebooks", () => {
  const fns = { f: { name: "f", params: ["x"], body: "x^3 + sin(2x)" } }
  const fxy = { g: { name: "g", params: ["x", "y"], body: "x^2 * y + sin(y)" } }
  const evf = (src: string, vars = {}, customFunctions: any = fns): any =>
    evaluateExpression(src, vars, false, customFunctions)

  it("expands chained symbolic variables in further symbolic operations", () => {
    // df = deriv(x^3 + 2x, x) stores "3x^2 + 2"; differentiating it must not be 0
    expect(ev("deriv(df, x)", { df: "3x^2 + 2" }).value).toBe("6x")
  })
  it("expands user-defined functions inside deriv", () => {
    expect(evf("deriv(f(x), x)").value).toBe("3x^2 + 2cos(2x)")
  })
  it("expands user-defined functions inside integrate", () => {
    const r = evf("integrate(f(x), x)").value
    expect(r).toContain("x^4 / 4")
    expect(r).toContain("cos(2x)")
    expect(r).toContain("+ C")
  })
  it("expands user-defined functions inside limit", () => {
    expect(evf("limit(f(x)/x, x, 0)").value).toBeCloseTo(2, 9)
  })
  it("expands user-defined functions inside taylor", () => {
    expect(evf("taylor(f(x), x, 0, 3)").value).toBe("2x - x^3 / 3")
  })
  it("expands user-defined functions inside simplify and expand", () => {
    expect(evf("simplify(f(x) - sin(2x))").value).toBe("x^3")
    expect(evf("expand(f(x + 1))").value).toBe("x^3 + 3x^2 + 3x + 1 + sin(2x + 2)")
  })
  it("expands multi-parameter functions inside grad", () => {
    const r = evaluateExpression("grad(g(x, y), x, y)", {}, false, fxy)
    expect(r.value).toEqual(["2x * y", "x^2 + cos(y)"])
  })
  it("never substitutes numeric bindings into symbolic operations", () => {
    expect(ev("simplify(x^2 + 2x^2)", { x: 5 }).value).toBe("3x^2")
  })
  it("plots symbolic strings stored in variables", () => {
    const r = ev("plot(p, -pi, pi)", { p: "x - x^3 / 6 + x^5 / 120" })
    expect(r.type).toBe("plot")
  })
  it("plots inline taylor results", () => {
    const r = ev("plot(taylor(sin(x), x, 0, 5), -pi, pi)")
    expect(r.type).toBe("plot")
  })
  it("still rejects numeric variables in plot position", () => {
    expect(ev("plot(p, -pi, pi)", { p: 5 }).type).toBe("error")
  })
})

describe("second-audit symbolic fixes", () => {
  it("simplify never produces NaN or Infinity coefficients from division by zero", () => {
    expect(ev("simplify(0/0)").value).toBe("0 / 0")
    expect(ev("simplify(x/0)").value).toBe("x / 0")
    expect(ev("simplify(2x/0)").value).not.toContain("Infinity")
  })
  it("deriv annotates exponential, logarithmic, and power rules distinctly", () => {
    expect(ev("deriv(2^x, x)").steps.some((s: any) => s.description === "Exponential rule")).toBe(true)
    expect(ev("deriv(x^x, x)").steps.some((s: any) => s.description === "Logarithmic differentiation")).toBe(true)
    expect(ev("deriv(x^3, x)").steps.some((s: any) => s.description === "Power rule")).toBe(true)
    expect(ev("deriv(x^3, x)").steps.some((s: any) => s.description === "Exponential rule")).toBe(false)
  })
  it("integrate linearity steps preserve minus signs", () => {
    const r = ev("integrate(x^2 - 3x + 1, x)")
    const lin = r.steps.find((s: any) => (s.description ?? "").includes("Linearity"))
    expect(lin).toBeTruthy()
    expect(lin.latex ?? lin.expr).toContain(" - ")
    expect(lin.latex ?? lin.expr).not.toContain("+ ∫ 3x")
  })
  it("degenerate equations never divide by zero", () => {
    const r = ev("solve(a*x - a*x = 5, x)")
    expect(String(r.value ?? r.error)).not.toContain("Infinity")
  })
  it("limit detects logarithmic divergence without mapping NaN to -∞", () => {
    expect(ev('limit(ln(x), x, 0, "+")').value).toBe("-∞")
    expect(ev("limit(ln(x), x, infinity)").value).toBe("∞")
    // undefined on the left — must throw, never report "-∞"
    expect(ev('limit(ln(x), x, 0, "-")').type).toBe("error")
    expect(ev('limit(sqrt(x), x, 0, "-")').type).toBe("error")
    expect(String(ev('limit(ln(x), x, 0, "-")').error ?? "")).not.toContain("-∞")
  })
  it("limit converges slowly-decaying and oscillating cases correctly", () => {
    expect(ev("limit(sqrt(x^2 + x) - x, x, infinity)").value).toBeCloseTo(0.5, 6)
    expect(ev("limit(sin(x), x, infinity)").type).toBe("error")
  })
  it("unquoted numeric solve produces a step-by-step work card", () => {
    const result = evaluateExpression("solve(2x + 3 = 11)", {})
    const work = explainLine("solve(2x + 3 = 11) =>", {}, {}, result as any)!
    expect(work).toBeTruthy()
    expect(work.equations).toBe(true)
    expect(work.steps.length).toBeGreaterThanOrEqual(3)
    expect(work.steps[0]).toContain("2x + 3 = 11")
    const withTarget = evaluateExpression("solve(2x + 3 = 11, x)", {})
    expect(explainLine("solve(2x + 3 = 11, x) =>", {}, {}, withTarget as any)).toBeTruthy()
  })
})
