import { expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"

it.each([
  ["(exp(1e-30) - 1) / 1e-30", 1],
  ["(1 - cos(1e-30)) / 1e-60", 0.5],
  ["(1e-30 - sin(1e-30)) / 1e-90", 1 / 6],
  ["ln(1 + 1e-40) / 1e-40", 1],
  ["(exp(0.125) + 1e-90 - exp(0.125)) / 1e-90", 1],
  ["1e-30 / (exp(1e-30) - 1)", 1],
  ["exp(0.125) - exp(0.125)", 0],
])("recovers digits lost to cancellation in %s", (expression, value) => {
  expect(evaluateExpression(expression)).toMatchObject({ type: "number", value })
})

it("can refine an approximate named operand after its definition was evaluated", () => {
  const { variables } = parseDocument("x = exp(1e-35)\ncopy = x\nx = 2")
  expect(evaluateExpression("(copy - 1) / 1e-35", variables)).toMatchObject({ type: "number", value: 1 })
})

it("reports unresolved cancellation at the bounded precision limit", () => {
  expect(evaluateExpression("(exp(0.125) + 1e-180 - exp(0.125)) / 1e-180")).toMatchObject({
    type: "error",
    value: expect.stringMatching(/precision/i),
  })
})
