import { expect, it } from "vitest"
import { evaluateExpression } from "../lib/calculator"

it.each(['solve("x = 0.0000000001")', 'solve("0.00000000000000000001*x = 0.000000000000000000000000000001")'])("preserves small linear roots: %s", (source) => {
  const result = evaluateExpression(source)
  expect(result.type).not.toBe("error")
  expect(result.value / 1e-10).toBeCloseTo(1)
})
it("does not collapse two small quadratic roots into zero", () => {
  const result = evaluateExpression('solve("x^2 = 0.00000000000000000001")')
  expect(result.value).toEqual([-1e-10, 1e-10])
})
it("does not infer a polynomial from a few samples of a trigonometric equation", () => {
  const result = evaluateExpression('solve("sin(2*pi*x) = 0", "x", 0.1)')
  expect(result.type).not.toBe("error")
  expect(Math.abs(Math.sin(2 * Math.PI * result.value))).toBeLessThan(1e-8)
})
it("rejects dates outside the representable range", () => {
  expect(evaluateExpression("999999999999999 days ago").type).toBe("error")
})

it("rejects nonlinear systems even when a nonlinearity vanishes at the old sample points", () => {
  expect(evaluateExpression('solve(["x + y + x*(x-1)*(x-2.5) = 10", "x - y = 4"])').type).toBe("error")
})
it("keeps small coefficients in linear systems", () => {
  expect(evaluateExpression('solve(["1e-20*x + 1e-20*y = 1e-19", "1e-20*x - 1e-20*y = 4e-20"])').value).toBe("x = 7, y = 3")
})

it.each(["1e-200*x^2 = 1e-200", "1e200*x^2 = 1e200"])("normalizes polynomial coefficients before the discriminant: %s", (equation) => {
  expect(evaluateExpression(`solve("${equation}")`).value).toEqual([-1, 1])
})
