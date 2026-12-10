import { expect, test } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { loose } from "../support/loose"

test("Statistics Functions", () => {
  // Mean (internal helper, but implicitly tested via std)

  // Std Dev
  const stdRes = evaluateExpression("std([2, 4, 4, 4, 5, 5, 7, 9])")
  expect(stdRes.value).toBeCloseTo(2)

  // Corr
  const corrRes = evaluateExpression("corr([1, 2, 3], [1, 2, 3])")
  expect(corrRes.value).toBeCloseTo(1)

  const corrRes2 = evaluateExpression("corr([1, 2, 3], [3, 2, 1])")
  expect(corrRes2.value).toBeCloseTo(-1)

  // Regression
  // y = 2x + 1 => x=[1,2,3], y=[3,5,7]
  const regRes = evaluateExpression("regress([1, 2, 3], [3, 5, 7])")
  expect(loose(regRes.value).slope).toBeCloseTo(2)
  expect(loose(regRes.value).intercept).toBeCloseTo(1)
  expect(loose(regRes.value).r2).toBeCloseTo(1)
})

test("Solver Function", () => {
  // x^2 = 4, guess 1 => 2
  const solve1 = evaluateExpression('solve("x^2 = 4", "x", 1)')
  expect(solve1.value).toBeCloseTo(2)

  // x + 5 = 10 => 5
  const solve2 = evaluateExpression('solve("x + 5 = 10")')
  expect(solve2.value).toBeCloseTo(5)
})

test("Advanced Plotting", () => {
  const plotArr = evaluateExpression("plot([10, 20, 30])")
  const data = loose(plotArr.value).data
  expect(data).toHaveLength(3)
  expect(data[0]).toEqual({ x: 0, y: 10 })
  expect(data[2]).toEqual({ x: 2, y: 30 })

  const plotScatter = evaluateExpression("plot([1, 2], [10, 20])")
  expect(loose(plotScatter.value).data).toEqual([
    { x: 1, y: 10 },
    { x: 2, y: 20 },
  ])
})
