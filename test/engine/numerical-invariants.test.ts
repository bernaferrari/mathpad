import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { derivative, integral } from "../../lib/math/calculus"
import { LinearAlgebra } from "../../lib/matrix"

describe("linear algebra numerical invariants", () => {
  it("preserves a small contribution when larger dot product terms cancel", () => {
    expect(evaluateExpression("dot([1e16, 1, -1e16], [1, 1, 1])").value).toBe(1)
  })

  it("uses the same cancellation-safe sum for matrix products", () => {
    expect(evaluateExpression("matmul([[1e16, 1, -1e16]], [[1], [1], [1]])").value).toEqual([[1]])
  })

  it.each([
    [1e16, 1, -1e16],
    [1, 1e16, -1e16],
    [-1e16, 1e16, 1],
  ])("retains the contribution regardless of term order: %s", (...terms) => {
    expect(LinearAlgebra.dot(terms, [1, 1, 1])).toBe(1)
    expect(LinearAlgebra.multiply([terms], [1, 1, 1])).toEqual([1])
  })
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

describe("changing units or the origin does not erase a result", () => {
  it.each([1e-200, 1, 1e200])("scales norms and rotation eigenvalues by %s", (scale) => {
    const a = [3 * scale, 4 * scale]
    expect(LinearAlgebra.norm([a]) / scale).toBeCloseTo(5, 12)
    expect(LinearAlgebra.norm(a, 3) / scale).toBeCloseTo(Math.cbrt(91), 12)
    for (const block of [
      [
        [0, -scale],
        [scale, 0],
      ],
      [
        [0, -scale, 0],
        [scale, 0, 0],
        [0, 0, 2 * scale],
      ],
    ]) {
      const roots = LinearAlgebra.eigenvalues(block)
      const im = roots.flatMap((v) => (typeof v === "number" ? [] : [v.im / scale])).sort((a, b) => a - b)
      expect(im).toHaveLength(2)
      expect(im[0]).toBeCloseTo(-1, 12)
      expect(im[1]).toBeCloseTo(1, 12)
    }
    const cyclic = LinearAlgebra.eigenvalues([
      [0, scale, 0],
      [0, 0, scale],
      [scale, 0, 0],
    ])
    const real = cyclic.filter((v) => typeof v === "number")
    expect(real).toHaveLength(1)
    expect(real[0] / scale).toBeCloseTo(1, 10)
  })

  it("keeps both diagonal eigenvalues when they differ by many orders of magnitude", () => {
    expect(
      LinearAlgebra.eigenvalues([
        [1e200, 1],
        [0, 1e-200],
      ]),
    ).toEqual([1e200, 1e-200])
  })

  it.each([1e6, 1e9, 1e10, 1e12])("preserves a slope when the vertical origin shifts by %s", (offset) => {
    for (const slope of [-2, 1, 1.03]) {
      const result = evaluateExpression(`deriv(${offset} + (${slope}) * x, 0)`)
      expect(result).toMatchObject({ type: "number", value: slope })
    }
  })

  it("does not infer an exact slope from quantized samples of an opaque function", () => {
    expect(() => derivative((x) => 1e12 + 1.03 * x, 0)).toThrow(/precision/i)
  })

  it("reads the exact slope of a custom affine function from its written body", () => {
    const customFunctions = {
      f: { name: "f", params: ["t"], body: "1e12 + 1.03 * t" },
    }
    for (const point of ["0", "2"]) {
      const result = evaluateExpression(`deriv(f, ${point})`, {}, false, customFunctions)
      expect(result).toMatchObject({ type: "number", value: 1.03 })
    }
  })

  it("reads the exact slope of a literal affine expression in an explicit variable", () => {
    for (const slope of [-2, 1, 1.03]) {
      const result = evaluateExpression(`deriv(1e12 + (${slope}) * t, t, 0)`)
      expect(result).toMatchObject({ type: "number", value: slope })
    }
    // A non-affine body still falls through to the numeric method.
    expect(evaluateExpression("deriv(x^3 + x, 2)").value).toBeCloseTo(13, 7)
  })

  it.each([1, 1e6, 1e8])("preserves net area when an odd component of scale %s cancels", (scale) => {
    const expected = 0.0002
    const f = (x: number) => scale * x + expected / 2
    expect(integral(f, -1, 1) / expected).toBeCloseTo(1, 3)
    expect(integral(f, 1, -1) / expected).toBeCloseTo(-1, 3)
  })
})

it("matches Pascal's triangle, including finite coefficients above the intermediate product range", () => {
  let row = [1n]
  for (let n = 1; n <= 1024; n++) {
    row = Array.from({ length: n + 1 }, (_, k) => (row[k - 1] ?? 0n) + (row[k] ?? 0n))
    if (n <= 64 || n === 1024) {
      const k = Math.floor(n / 2)
      expect(evaluateExpression(`nCr(${n}, ${k})`).value).toBe(Number(row[k]))
    }
  }
})
