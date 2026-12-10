import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { explainSolve } from "../../lib/notebook/solve-steps"
import { loose } from "../support/loose"

it.each(['solve("x = 0.0000000001")', 'solve("0.00000000000000000001*x = 0.000000000000000000000000000001")'])(
  "preserves small linear roots: %s",
  (source) => {
    const result = evaluateExpression(source)
    expect(result.type).not.toBe("error")
    expect(loose(result.value) / 1e-10).toBeCloseTo(1)
  },
)
it("does not collapse two small quadratic roots into zero", () => {
  const result = evaluateExpression('solve("x^2 = 0.00000000000000000001")')
  expect(result.value).toEqual([-1e-10, 1e-10])
})
it("does not infer a polynomial from a few samples of a trigonometric equation", () => {
  const result = evaluateExpression('solve("sin(2*pi*x) = 0", "x", 0.1)')
  expect(result.type).not.toBe("error")
  expect(Math.abs(Math.sin(2 * Math.PI * loose(result.value)))).toBeLessThan(1e-8)
})
it("rejects dates outside the representable range", () => {
  expect(evaluateExpression("999999999999999 days ago").type).toBe("error")
})

it("rejects nonlinear systems even when a nonlinearity vanishes at the old sample points", () => {
  expect(evaluateExpression('solve(["x + y + x*(x-1)*(x-2.5) = 10", "x - y = 4"])').type).toBe("error")
})
it("keeps small coefficients in linear systems", () => {
  expect(evaluateExpression('solve(["1e-20*x + 1e-20*y = 1e-19", "1e-20*x - 1e-20*y = 4e-20"])').value).toBe(
    "x = 7, y = 3",
  )
})

it.each(["1e-200*x^2 = 1e-200", "1e200*x^2 = 1e200"])(
  "normalizes polynomial coefficients before the discriminant: %s",
  (equation) => {
    expect(evaluateExpression(`solve("${equation}")`).value).toEqual([-1, 1])
  },
)
it.each([
  ["1e308*x^2 = 1e-308", 1e-308],
  ["1e-200*x^2 = 1e200", 1e200],
])("preserves roots across extreme coefficient scales: %s", (equation, magnitude) => {
  const result = evaluateExpression(`solve("${equation}")`)
  expect(result.type, String(result.value)).not.toBe("error")
  expect(result.value).toHaveLength(2)
  expect(loose(result.value)[0] / Number(magnitude)).toBeCloseTo(-1, 10)
  expect(loose(result.value)[1] / Number(magnitude)).toBeCloseTo(1, 10)
})
it("does not collapse two representable nearby roots into one", () => {
  const result = evaluateExpression('solve("x^2 - 2*x + 0.9999999999999999 = 0")')
  expect(result.type).not.toBe("error")
  expect(result.value).toHaveLength(2)
  expect(loose(result.value)[0]).toBeLessThan(1)
  expect(loose(result.value)[1]).toBeGreaterThan(1)
})
it("rejects coefficient normalization that discards a nonzero term", () => {
  const result = evaluateExpression('solve("1e308*x^2 + x = 1e-308")')
  expect(result.type).toBe("error")
  expect(result.value).toMatch(/precision|scale|represent/i)
})
it("preserves complex roots across extreme coefficient scales", () => {
  const result = evaluateExpression('solve("1e308*x^2 + 1e-308 = 0")')
  expect(result.type).not.toBe("error")
  expect(loose(result.value).map((root: any) => root.im / 1e-308)).toEqual([-1, 1])
})
it("does not turn a small negative discriminant into a real repeated root", () => {
  const result = evaluateExpression('solve("x^2 - 2*x + 1.0000000000000002 = 0")')
  expect(result.type).not.toBe("error")
  expect(result.value).toHaveLength(2)
  expect(loose(result.value)[0].im).toBeLessThan(0)
  expect(loose(result.value)[1].im).toBeGreaterThan(0)
})
it("declines work that would discard coefficients or conceal almost repeated roots", () => {
  expect(explainSolve("1e308*x^2 = 1e-308")).toBeNull()
  expect(explainSolve("x^2 - 2*x + 0.9999999999999999 = 0")).toBeNull()
})
it("rejects a linear root smaller than the representable range", () => {
  const result = evaluateExpression('solve("1e308*x = 1e-308")')
  expect(result.type).toBe("error")
  expect(result.value).toMatch(/representable/)
})

it("proves rational identities and retains the original denominator restriction", () => {
  const identity = evaluateExpression('solve("x/x = 1")')
  expect(identity.type).toBe("string")
  expect(identity.value).toMatch(/Every real value of x.*x ≠ 0/)
  expect(evaluateExpression('solve("x = x^2/x")').value).toMatch(/Every real value of x.*x ≠ 0/)
  expect(evaluateExpression('solve("(x^2 - 1)/(x - 1) = x + 1")').value).toMatch(/Every real value of x.*≠ 0/)
  expect(evaluateExpression('solve("0/(x-x) = 0")').value).toMatch(/denominator is always zero/)
  expect(evaluateExpression('solve("(x + 1)/x = 2")').value).toBe(1)
})
