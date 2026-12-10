import { describe, it, expect } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { loose } from "../support/loose"

describe("Linear Algebra Suite", () => {
  it("should generate identity matrices", () => {
    const res = evaluateExpression("eye(2)")
    expect(res.value).toEqual([
      [1, 0],
      [0, 1],
    ])
  })

  it("should calculate determinants", () => {
    const res = evaluateExpression("det([[1, 2], [3, 4]])")
    expect(res.value).toBe(-2)
  })

  it("should calculate 3x3 determinants", () => {
    const res = evaluateExpression("det([[1, 0, 0], [0, 1, 0], [0, 0, 1]])")
    expect(res.value).toBe(1)
  })

  it("should perform matrix multiplication", () => {
    const res = evaluateExpression("matmul([[1, 2]], [[3], [4]])")
    expect(res.value).toEqual([[11]])
  })

  it("should calculate matrix inverse", () => {
    const res = evaluateExpression("inv([[1, 2], [3, 4]])")
    const expected = [
      [-2, 1],
      [1.5, -0.5],
    ]
    expected.forEach((row, i) => row.forEach((v, j) => expect(loose(res.value)[i][j]).toBeCloseTo(v, 12)))
  })

  it("should transpose matrices", () => {
    const res = evaluateExpression("transpose([[1, 2], [3, 4]])")
    expect(res.value).toEqual([
      [1, 3],
      [2, 4],
    ])
  })
})
