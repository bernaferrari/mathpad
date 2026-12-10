import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { LinearAlgebra } from "../../lib/matrix"
import { loose, type Loose } from "../support/loose"

function value(expression: string): Loose {
  const result = evaluateExpression(expression)
  expect(result.type, String(result.value)).not.toBe("error")
  return result.value
}

describe("numeric edge cases", () => {
  it("preserves tiny nonzero trigonometric values", () => {
    expect(value("sin(1e-13)")).toBe(Math.sin(1e-13))
    expect(value("tan(1e-13)")).toBe(Math.tan(1e-13))
    expect(value("sin(pi + 1e-10)")).toBe(Math.sin(Math.PI + 1e-10))
  })
  it("converts large quantities without overflowing an unnecessary base-unit intermediate", () => {
    expect(value("1e308 km in km")).toBe(1e308)
    expect(value("1e308 km / (1e308 km)")).toBe(1)
    expect(value("1e308 km == 1e308 km")).toBe(1)
    expect(value("1e308 mm / (1e-4 km)") / 1e306).toBeCloseTo(1, 12)
    expect(value("1e-308 km / (1e4 mm)") / 1e-306).toBeCloseTo(1, 12)
  })
  it.each([1e200, 1e-200])(
    "divides complex numbers at scale %s without intermediate overflow or underflow",
    (scale) => {
      const result = evaluateExpression("z / z", { z: { __custom_type: "complex", re: scale, im: scale } })
      expect(result.type, String(result.value)).not.toBe("error")
      expect(loose(result.value).re).toBeCloseTo(1, 12)
      expect(loose(result.value).im).toBe(0)
    },
  )
  it("keeps finite complex division components when the scale ratio overflows", () => {
    const z = { __custom_type: "complex", re: 1.7e308, im: 0 }
    const w = { __custom_type: "complex", re: 0.7, im: 0.7 }
    const result = evaluateExpression("z / w", { z, w })
    expect(result.type, String(result.value)).not.toBe("error")
    expect(loose(result.value).re / 1e308).toBeCloseTo(1.7 / 1.4, 12)
    expect(loose(result.value).im).toBe(-loose(result.value).re)
  })
  it("computes modulo without overflowing the intermediate quotient", () => {
    expect(value("1e308 mod 3")).toBe(1)
    expect(value("1 mod 1e-308")).toBe(0)
    expect(evaluateExpression("x mod 3", { x: 1e308 }).value).toBe(1e308 % 3)
    expect(value("-7 mod 3")).toBe(2)
    expect(value("7 mod -3")).toBe(-2)
  })
  it.each([
    ["round(1e21, 2)", 1e21],
    ["round(1.25e-7, 8)", 1.3e-7],
    ["round(-1.25e-7, 8)", -1.3e-7],
    ["round(1.005, 2)", 1.01],
    ["round(1234, -2)", 1200],
    ["round(1e300, 20)", 1e300],
    ["round(123, -400)", 0],
  ])("%s", (expression, expected) => expect(value(expression as string)).toBe(expected))

  it("inverts small-valued matrices without treating them as singular", () => {
    const inverse = value("inv([[0.00001, 0], [0, 0.00001]])")
    expect(inverse[0][0]).toBeCloseTo(100000)
    expect(inverse[1][1]).toBeCloseTo(100000)
    expect(inverse[0][1]).toBe(0)
    expect(inverse[1][0]).toBe(0)
  })
  it("rejects ragged matrix products instead of discarding extra entries", () => {
    expect(evaluateExpression("[[1, 2], [3, 4, 5]] * [[1], [1]]").type).toBe("error")
  })
  it("pivots for a zero leading entry and preserves the input", () => {
    const m = [
      [0, 2],
      [1, 3],
    ]
    expect(LinearAlgebra.det(m)).toBe(-2)
    expect(LinearAlgebra.inv(m)).toEqual([
      [-1.5, 1],
      [0.5, 0],
    ])
    expect(m).toEqual([
      [0, 2],
      [1, 3],
    ])
    expect(() =>
      LinearAlgebra.inv([
        [1, 2],
        [2, 4],
      ]),
    ).toThrow(/singular/)
  })
})

it("groups rows with names that coincide with JavaScript object properties", () => {
  const frame = value(
    'dataframe([["kind", "amount"], ["constructor", 2], ["__proto__", 3], ["constructor", 4]]).groupBy("kind").agg({amount: "sum"})',
  )
  expect(frame.data).toEqual([
    { group: "constructor", amount_sum: 6 },
    { group: "__proto__", amount_sum: 3 },
  ])
})

it("handles larger matrices and verifies their inverse by multiplication", () => {
  const n = 18
  const matrix = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 2 : j === i + 1 ? 1 : 0)),
  )
  expect(LinearAlgebra.det(matrix)).toBe(2 ** n)
  const product = LinearAlgebra.multiply(matrix, LinearAlgebra.inv(matrix))
  product.forEach((row: number[], i: number) => row.forEach((v, j) => expect(v).toBeCloseTo(i === j ? 1 : 0)))
})
