import { expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"
import { workToLatex } from "../../lib/notebook/latex"

it.each([
  ["r = sqrt(2)\ntwice = 2r", "twice^2", 8],
  ["r = sqrt(2)\ns = sqrt(8)", "s / r", 2],
  ["r = sqrt(2)\nq = (1 + r)^2", "q - 2r", 3],
  ["turn = 2pi", "turn / pi", 2],
  ["turn = 2π", "sqrt(turn^2) / π", 2],
  ["turn = 2pi", "sin(turn / 12)", 0.5],
  ["turn = 2pi", "cos(turn / 4)", 0],
  ["r = sqrt(2)\na = pi * r", "(a / pi)^2", 2],
  ["r = sqrt(2)", "r == 1.4142135623730951", 0],
  ["r = sqrt(2)\nr += sqrt(8)", "r^2", 18],
  ["pi = 3", "pi + 1", 4],
])("keeps notebook symbols exact in %s → %s", (source, expression, value) => {
  const { variables } = parseDocument(source)
  expect(evaluateExpression(expression, variables)).toMatchObject({ type: "number", value })
})

it("keeps a tiny symbolic residual instead of cancelling a rounded value", () => {
  const result = evaluateExpression("sqrt(2) - 1.4142135623730951")
  expect(result.type).toBe("number")
  expect(result.value).toBeLessThan(0)
  expect(result.value).toBeGreaterThan(-1e-16)
})

it("shows symbolic substitutions and the exact expression in worked answers", () => {
  const { variables } = parseDocument("r = sqrt(2)")
  const result = evaluateExpression("pi * r", variables)
  const work = explainLine("pi * r =>", variables, {}, result)
  expect(work?.steps.filter((step) => step === "π × sqrt(2)")).toHaveLength(1)
  expect(work?.approximate).toBe(true)
  expect(workToLatex(work!)).toContain("\\sqrt{2}")
  expect(workToLatex(work!)).toContain("\\pi")
})

it("keeps symbols inside pure notebook-defined functions", () => {
  const { variables, functions } = parseDocument(
    "r = sqrt(2)\narea(x) = pi * x^2\nscale(x) = r * x\nnested(x) = scale(x) + area(x)",
  )
  expect(evaluateExpression("area(r) / pi", variables, false, functions).value).toBe(2)
  expect(evaluateExpression("scale(r)", variables, false, functions).value).toBe(2)
  expect(evaluateExpression("nested(r) - 2pi", variables, false, functions).value).toBe(2)
  const shadowed = parseDocument("r = sqrt(2)\nf(r) = r^2")
  expect(evaluateExpression("f(3)", shadowed.variables, false, shadowed.functions).value).toBe(9)
})

it("checks symbolic ordering and recovers a small residual from π", () => {
  expect(evaluateExpression("sqrt(2) < 1.4142135623730951").value).toBe(1)
  expect(evaluateExpression("sin(pi/4)^2").value).toBe(0.5)
  expect(evaluateExpression("tan(pi/2)").type).toBe("error")
  const lowerPi = "3.1415926535897932384626433832795028841971693993751058209749445923"
  const residual = evaluateExpression(`pi - ${lowerPi}`)
  expect(residual).toMatchObject({ type: "number", value: 7.816406286208999e-66 })
  expect(residual.precision).toBeGreaterThan(64)
})

it.each([
  ["r = cbrt(2)", "r^3", 2],
  ["r = cbrt(999983)", "r^3", 999983],
  ["r = cbrt(999983)", "r^-3", 1 / 999983],
  ["r = cbrt(999983)", "r / r", 1],
  ["r = cbrt(-2)\ns = cbrt(16)", "s / r", -2],
  ["r = cbrt(2/27)", "27r^3", 2],
  ["r = cbrt(2) * sqrt(2)", "r^6", 32],
  ["growth = e^3", "ln(growth)", 3],
  ["growth = exp(-3)", "ln(growth)", -3],
  ["growth = 3e ^ 2", "ln(growth / 3)", 2],
  ["amount = ln(12)\npart = ln(3)", "(amount - part) / ln(2)", 2],
  ["amount = ln(9/4)", "exp(amount)", 2.25],
  ["amount = ln(9/4)", "e^amount", 2.25],
  ["growth = e^3", "cbrt(growth) / e", 1],
  ["amount = ln(8)", "log(1000) + amount / ln(2)", 6],
  ["amount = cbrt(2)", "ln(amount) * 3 == ln(2)", 1],
  ["amount = ln(8) / 3", "exp(amount)", 2],
  ["base = 6\namount = base^3", "log(amount, base)", 3],
  ["e = 2\ngrowth = e^3", "growth", 8],
])("keeps cube roots, e and logs exact in %s → %s", (source, expression, value) => {
  const { variables } = parseDocument(source)
  expect(evaluateExpression(expression, variables)).toMatchObject({ type: "number", value })
})

it("retains symbols even when a decimal rounds to the same number", () => {
  const { variables } = parseDocument("r = cbrt(2)\ngrowth = e^3\nweight = ln(2)")
  expect(evaluateExpression("r", variables).exact?.kind).toBe("symbolic")
  expect(evaluateExpression("growth", variables).exact?.kind).toBe("symbolic")
  expect(evaluateExpression("weight", variables).exact?.kind).toBe("symbolic")
  expect(evaluateExpression("r == 1.2599210498948732", variables).value).toBe(0)
  expect(evaluateExpression("weight == 0.6931471805599453", variables).value).toBe(0)
})

it("retains domain errors and the numerical path for other operations", () => {
  expect(evaluateExpression("ln(0)").type).toBe("error")
  expect(evaluateExpression("log(4, 1)").type).toBe("error")
  expect(evaluateExpression("log(3, 2)").value).toBeCloseTo(Math.log2(3), 13)
  expect(evaluateExpression("exp(0.25)").value).toBe(Math.exp(0.25))
})

it("includes cube roots and prime logs in working and standard LaTeX", () => {
  const root = evaluateExpression("2cbrt(2)")
  const rootWork = explainLine("cbrt(16) =>", {}, {}, root)
  expect(rootWork?.steps).toContain("2 × cbrt(2)")
  expect(workToLatex(rootWork!)).toContain("\\sqrt[3]{2}")
  const log = evaluateExpression("ln(12)")
  const logWork = explainLine("ln(12) =>", {}, {}, log)
  expect(logWork?.steps).toContain("2 × ln(2) + ln(3)")
  expect(workToLatex(logWork!)).toContain("\\ln(2)")
})
