import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../lib/calculator"
import { derivative, integral } from "../lib/math/calculus"
import { LinearAlgebra } from "../lib/matrix"

describe("linear algebra numerical invariants", () => {
  it("preserves a small contribution when larger dot product terms cancel", () => {
    expect(evaluateExpression("dot([1e16, 1, -1e16], [1, 1, 1])").value).toBe(1)
  })

  it("uses the same cancellation-safe sum for matrix products", () => {
    expect(evaluateExpression("matmul([[1e16, 1, -1e16]], [[1], [1], [1]])").value).toEqual([[1]])
  })

  it.each([[1e16, 1, -1e16], [1, 1e16, -1e16], [-1e16, 1e16, 1]])(
    "retains the contribution regardless of term order: %s",
    (...terms) => {
      expect(LinearAlgebra.dot(terms, [1, 1, 1])).toBe(1)
      expect(LinearAlgebra.multiply([terms], [1, 1, 1])).toEqual([1])
    },
  )
})

describe("analytic calculus invariants", () => {
  it.each([
    [(x: number) => x * x, 0, 3, 9],
    [Math.sin, 0, Math.PI, 2],
    [(x: number) => Math.abs(x - 0.3), 0, 1, 0.29],
  ])("integrates a known function and reverses sign with its bounds", (f, a, b, expected) => {
    expect(integral(f, a, b)).toBeCloseTo(expected, 9)
    expect(integral(f, b, a)).toBeCloseTo(-expected, 9)
  })

  it.each([
    [(x: number) => x * x * x, 2, 12],
    [Math.sin, Math.PI / 3, 0.5],
    [Math.exp, 0, 1],
  ])("differentiates a known smooth function", (f, x, expected) => {
    expect(derivative(f, x)).toBeCloseTo(expected, 7)
  })
})
