import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { parseDocument } from "../../lib/notebook/document"
import { formatAnswer } from "../../lib/notebook/format"
import { explainLine } from "../../lib/notebook/explain"
import { workToLatex } from "../../lib/notebook/latex"

it.each([
  ["(10^100) + 1 - (10^100)", 1],
  ["0.1 + 0.2 - 0.3", 0],
  ["(1/3 + 1/6) * 6", 3],
  ["9007199254740993 > 9007199254740992", 1],
  ["1 > 0.99999999999999999", 1],
  ["-7 mod 3", 2],
  ["1 + 2^-53", 1],
  ["1 + 2^-53 + 2^-90", 1 + Number.EPSILON],
  ["2^-1075 + 2^-1100", Number.MIN_VALUE],
])("evaluates exact scalar arithmetic in %s", (source, value) => {
  expect(evaluateExpression(source)).toMatchObject({ type: "number", value })
})

it("preserves wide integers across notebook lines and formats all significant digits", () => {
  const notebook = parseDocument("base = 9007199254740992\nnext = base + 1 =>\nnext - base =>")
  const next = evaluateExpression("next", notebook.variables)
  expect(formatAnswer("next", next).replace(/\D/g, "")).toBe("9007199254740993")
  expect(evaluateExpression("next - base", notebook.variables)).toMatchObject({ type: "number", value: 1 })
})

it.each(["exp(-10000)", "e^(-10000)", "1e-180 / 1e180"])(
  "reports a nonzero answer below the available range in %s",
  (source) => {
    expect(evaluateExpression(source)).toMatchObject({
      type: "error",
      value: expect.stringMatching(/too small|underflow/i),
    })
  },
)

it("preserves angles that are representably close to a quarter turn", () => {
  const angle = Math.PI / 2 + 2 * Number.EPSILON
  expect(evaluateExpression("cos(pi / 2 + 4.440892098500626e-16)").value).toBe(Math.cos(angle))
  expect(evaluateExpression("tan(pi / 2 + 4.440892098500626e-16)").value).toBe(Math.tan(angle))
})

it("keeps a fraction exact across assignment, aliases and compound edits", () => {
  const { variables } = parseDocument("portion = 1/3\nremaining = portion\nremaining += 1/6\nremaining *= 6")
  expect(evaluateExpression("portion > 0.3333333333333333", variables).value).toBe(1)
  expect(evaluateExpression("remaining", variables).value).toBe(3)
  expect(evaluateExpression("x = 1/3 => x - 1/3").value).toBe(0)
})

it("uses exact comparisons to select conditional branches", () => {
  expect(evaluateExpression("if(1 > 0.99999999999999999, 5, sqrt(-1))").value).toBe(5)
  const { variables } = parseDocument("portion = if(1, 1/3, 1/0)")
  expect(evaluateExpression("portion > 0.3333333333333333", variables).value).toBe(1)
})

it("clears exact information when a variable receives a numerical result", () => {
  const { variables } = parseDocument("x = 0.99999999999999999\nx = cos(0)")
  expect(evaluateExpression("x < 1", variables).value).toBe(0)
})

it("shows the fraction in working and marks the rounded decimal with approximation", () => {
  const { variables } = parseDocument("portion = 1/3")
  const result = evaluateExpression("portion * 2", variables)
  const work = explainLine("portion * 2 =>", variables, {}, result)
  expect(work).toEqual({
    steps: ["portion × 2", "(1 ÷ 3) × 2", "2 ÷ 3", "0.6667"],
    label: undefined,
    approximate: true,
  })
  expect(workToLatex(work!)).toContain("&\\approx 0.6667")
})

it("shows the previous fraction in compound-assignment work", () => {
  const before = parseDocument("portion = 1/3").variables
  const after = parseDocument("portion = 1/3\nportion += 1/6").variables
  const result = evaluateExpression("portion", after)
  expect(explainLine("portion += 1/6 =>", before, {}, result)).toEqual({
    label: "portion",
    steps: ["portion + (1 ÷ 6)", "(1 ÷ 3) + (1 ÷ 6)", "2 ÷ 6 + 1 ÷ 6", "(2 + 1) ÷ 6", "3 ÷ 6", "0.5"],
    notes: [undefined, undefined, "Use a common denominator", "Combine the numerators", "Keep the denominator"],
  })
})

it.each([
  ["0.1 + 50% - 0.15", 0],
  ["(20% + 10%) * 3 - 0.9", 0],
  ["0.3 * 10% - 0.03", 0],
  ["(9007199254740992 + 1) + 0% - 9007199254740992", 1],
  ["sqrt((10^100 + 1)^2) - 10^100", 1],
  ["cbrt(-(10^30 + 1)^3) + 10^30", -1],
  ["(9/49)^(1/2) > 0.42857142857142855", 1],
  ["abs(-9007199254740993) - 9007199254740992", 1],
])("uses exact percentages and rational roots in %s", (source, value) => {
  expect(evaluateExpression(source)).toMatchObject({ type: "number", value })
})

it("retains exact percentages and roots when stored in named values", () => {
  const { variables } = parseDocument("discount = 30%\nportion = sqrt(1/9)")
  expect(evaluateExpression("discount * 3 - 0.9", variables).value).toBe(0)
  expect(evaluateExpression("portion > 0.3333333333333333", variables).value).toBe(1)
})

it("uses the normal evaluator for complex, irrational and overridden roots", () => {
  expect(evaluateExpression("sqrt(-4)").value).toMatchObject({ re: 0, im: 2 })
  expect(evaluateExpression("sqrt(2)").value).toBe(Math.sqrt(2))
  expect(evaluateExpression("sqrt(9)", { sqrt: 4 }).value).toBe(36)
  expect(evaluateExpression("sqrt(9)", {}, false, { sqrt: { name: "sqrt", params: ["x"], body: "x + 1" } }).value).toBe(
    10,
  )
})
