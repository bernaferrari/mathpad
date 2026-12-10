import { evaluateExpression } from "../../lib/calculator"
import { DataFrame } from "../../lib/dataframe"
import { expect, test, describe } from "vitest"
import { loose } from "../support/loose"

describe("Enterprise Features", () => {
  test("DataFrame Creation", () => {
    const data = [
      { a: 1, b: 2 },
      { a: 3, b: 4 },
    ]
    const result = evaluateExpression("dataframe(data)", { data })
    expect(result.value).toBeInstanceOf(DataFrame)
    expect((result.value as DataFrame).length).toBe(2)
  })

  test("Stats: Linear Regression", () => {
    const x = [1, 2, 3, 4, 5]
    const y = [2, 4, 6, 8, 10]
    // Slope should be 2, intercept 0
    const result = evaluateExpression("linreg(x, y)", { x, y })
    expect(loose(result.value).slope).toBeCloseTo(2)
    expect(loose(result.value).intercept).toBeCloseTo(0)
    expect(loose(result.value).r2).toBeCloseTo(1)
  })

  test("Stats: Normal Distribution", () => {
    const result = evaluateExpression("dist = normal(0, 1) => dist.cdf(0)")
    expect(result.value).toBeCloseTo(0.5)
  })

  test("DataFrame Operations", () => {
    const data = [
      { cat: "A", val: 10 },
      { cat: "A", val: 20 },
      { cat: "B", val: 5 },
    ]
    // Test GroupBy via "pipe" logic or just method calls if exposed?
    // Currently we exposed standard JS methods on DataFrame via member access in evaluateAst?
    // evaluateAst handles member access: `obj[node.property]`.
    // So `df.head(1)` should work if `head` is on the instance.

    const result = evaluateExpression("df = dataframe(data) => df.head(1)", {
      data,
    })
    expect((result.value as DataFrame).length).toBe(1)
  })
})
