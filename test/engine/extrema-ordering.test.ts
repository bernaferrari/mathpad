import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"

it.each([
  ["max([1000000000000,1000000000001])", 1000000000001],
  ["min([1000000000001,1000000000000])", 1000000000000],
  ["max(1,1.0000000000001)", 1.0000000000001],
  ["min(1.0000000000001,1)", 1],
])("orders distinct values strictly in %s", (source, expected) => {
  expect(evaluateExpression(source).value).toBe(expected)
})

it("orders quantities after conversion while retaining the selected value's unit", () => {
  expect(evaluateExpression("max([1000000000000 m,100000000000.1 cm])").value).toMatchObject({
    val: 1000000000000,
    unit: "m",
  })
  expect(evaluateExpression("max([1000000000000 m,100000000000100 cm])").value).toMatchObject({
    val: 100000000000100,
    unit: "cm",
  })
  expect(evaluateExpression("min([100000000000100 cm,1000000000000 m])").value).toMatchObject({
    val: 1000000000000,
    unit: "m",
  })
  expect(evaluateExpression("max([0 celsius,33 fahrenheit])").value).toMatchObject({ val: 33, unit: "fahrenheit" })
  expect(evaluateExpression("max(1000000000000 m,1000000000001)").type).toBe("error")
  expect(evaluateExpression("min(1000000000001,1000000000000 m)").type).toBe("error")
  expect(evaluateExpression("min([1 m,1 s])").type).toBe("error")
})

it("uses exact equality for rational arithmetic and a tolerance for numerical functions", () => {
  expect(evaluateExpression("0.1 + 0.2 == 0.3").value).toBe(1)
  expect(evaluateExpression("1000000000000 == 1000000000001").value).toBe(0)
  expect(evaluateExpression("sqrt(2)^2 == 2").value).toBe(1)
})
