import { expect, it } from "vitest"
import { evaluateExpression as evaluate, formatResult } from "../../../lib/calculator"
import { explainLine } from "../../../lib/notebook/explain"
import { loose } from "../../support/loose"

it.each([
  ["1 m in cm * 2", "200 cm"],
  ["1 m to cm / 2", "50 cm"],
  ["1 m as cm + 20 cm", "120 cm"],
  ["1 m in cm * (2 + 3)", "500 cm"],
  ["1 m in cm * 1", "100 cm"],
  ["2 m + 30 cm in mm", "2300 mm"],
  ["3 ft * 2 in inches", "72 inches"],
  ["1 ft in in", "12 in"],
  ["5 in in in", "5 in"],
  ["5 in in cm * 2", "25.4 cm"],
  ["2 in * 3 in", "6 in^2"],
  ["2 ft^2 in in^2", "288 in^2"],
  ["1 m in cm in mm", "1000 mm"],
  ["72 km/h in m/s * 2", "40 m/s"],
  ["1 m in cm == 100 cm", "1"],
  ["100 cm == 1 m in cm", "1"],
  ["1 m in cm < 101 cm in m < 2 m in cm", "1"],
  ["1 m in cm * 2 < 2 m", "0"],
])("preserves quantity and operator boundaries in %s", (source, expected) => {
  expect(formatResult(evaluate(source))).toBe(expected)
})

it.each(["1 m in cm * count", "1 m in cm count"])("substitutes only the multiplier in %s", (source) => {
  const scope = { cm: 4, count: 3 }
  const result = evaluate(source, scope)
  expect(formatResult(result)).toBe("300 cm")
  expect(explainLine(source, scope, {}, result)?.steps).toContain("1 m in cm × 3")
})

it("matches an independent integer length scale across unit pairs and scalar operations", () => {
  // Tenths of a millimetre. The inch is exactly 25.4 mm and a foot is 12 inches.
  const lengths = Object.entries({ mm: 10, cm: 100, m: 10000, in: 254, ft: 3048 })
  for (const [from, sourceLength] of lengths) {
    for (const [to, targetLength] of lengths) {
      for (const scalar of [-3, 0.5, 1, 2]) {
        const source = `7 ${from} in ${to} * ${scalar}`
        const result = evaluate(source)
        expect(result.unit, source).toBe(to)
        expect(loose(result.value).val, source).toBeCloseTo((7 * sourceLength * scalar) / targetLength, 9)
      }
    }
  }
})
