import { expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"
import { getNumberStyle, setNumberStyle } from "../../lib/notebook/locale"

function work(source: string, scope: Record<string, unknown> = {}) {
  const result = evaluateExpression(source, scope)
  expect(result.type, source).not.toBe("error")
  return explainLine(source, scope, {}, result)!
}

it("uses population variance and keeps repeating means as fractions", () => {
  const result = work("variance([1,2,4])")
  expect(result.steps[1]).toBe("((1 − 7 ÷ 3)^2 + (2 − 7 ÷ 3)^2 + (4 − 7 ÷ 3)^2) ÷ 3")
  expect(result.steps[2]).toBe("(14 ÷ 3) ÷ 3")
  expect(result.notes?.[2]).toContain("population")
  expect(result.approximate).toBe(true)
})

it.each(["std", "stddev", "stdev"])("takes the square root for %s", (name) => {
  expect(work(`${name}([1,3])`).steps.slice(1)).toEqual([
    "sqrt(((1 − 2)^2 + (3 − 2)^2) ÷ 2)",
    "sqrt(2 ÷ 2)",
    "sqrt(1)",
    "1",
  ])
})

it("explains extrema and long medians by the chosen position", () => {
  expect(work("min([4,-3,5])").steps[1]).toBe("min([−3, 4, 5])")
  expect(work("max(4,5,1)").notes?.[1]).toContain("last")
  expect(work("median([5,2,6,8,1,9,11,12,3])").notes?.[1]).toContain("position 5")
  expect(work("median([5,2,6,8,1,9,11,12,3,4])").steps[1]).toBe("(5 + 6) ÷ 2")
})

it("groups subtotals without expanding an entire list or relying on worker-only metadata", () => {
  const scores = Array.from({ length: 100 }, (_, i) => i + 1)
  const inline = work(`mean([${scores.join(",")}])`)
  const named = work("mean(scores)", { scores })
  expect(inline.steps.slice(1)).toEqual(named.steps.slice(1))
  expect(named.steps.slice(1)).toEqual(["(325 + 950 + 1575 + 2200) ÷ 100", "5050 ÷ 100", "50.5"])
  expect(work("mean(scores)", { scores: [0.1, 0.2, 0.3] }).steps[2]).toBe("0.6 ÷ 3")
})

it("keeps large column formulas short and avoids giving nested lists the wrong count", () => {
  const scores = Array.from({ length: 1000 }, (_, i) => i + 1)
  expect(work("mean(scores)", { scores }).steps[1]).toBe("sum(scores) ÷ 1000")
  expect(work("sum(scores)", { scores }).steps[1]).toBe("sum(take(scores, 500)) + sum(slice(scores, 500))")
  expect(work("median(scores)", { scores }).notes?.[1]).toContain("500 and 501")
  expect(work("stdev(scores)", { scores }).steps[1]).toBe("sqrt(variance(scores))")
  expect(
    work("mean(scores)", {
      scores: [
        [1, 2],
        [3, 4],
      ],
    }).steps,
  ).toEqual(["mean(scores)", "2.5"])
})

it("derives compound factors without treating a rounded m/s factor as exact", () => {
  const { variables } = parseDocument("speed = 72 km/h\nwidth = 5 km\namount = 4")
  const speed = work("speed in m/s", variables)
  expect(speed.notes?.[2]).toBe("1 m/s = 3.6 km/h")
  expect(speed.steps[2]).toBe("(72 ÷ 3.6) m ÷ s")
  expect(work("width in m", variables).steps[2]).toBe("(5 × 1000) m")
  expect(work("amount km in m", variables).steps[2]).toBe("(4 × 1000) m")
  expect(work("1 m/s^2 in km/h^2").notes?.[1]).toBe("1 m/s² = 12960 km/h²")
  expect(work("1 m^2 in cm^2").steps[1]).toBe("(1 × 10000) cm²")
  expect(work("10 m / 2 s in km/h").steps[1]).toBe("(5 × 3.6) km ÷ h")
  expect(work("1 m in in").steps[1]).toBe("(1 ÷ 0.0254) in")
  expect(work("5 in cm").steps[1]).toBe("(5 × 2.54) cm")
})

it("uses π, exact ratios and labeled approximate exchange rates", () => {
  expect(work("90 deg in rad").steps[1]).toBe("(90 ÷ 360 × (2 × π)) rad")
  expect(work("1 knot in km/h").notes?.[1]).toBe("1 knot = 1.852 km/h")
  expect(work("1 yd in nmi").steps[1]).toBe("(1 × 1143 ÷ 2315000) nmi")
  expect(work("10 EUR in GBP").notes?.[1]).toContain("approximate exchange rates")
})

it("uses offsets for absolute temperatures and only scales differences", () => {
  expect(work("68 F in K").steps.slice(1)).toEqual([
    "((68 − 32) × 5 ÷ 9) °C",
    "(((68 − 32) × 5 ÷ 9) + 273.15) K",
    "293.15 K",
  ])
  expect(work("273.15 K in F").steps[1]).toBe("(273.15 − 273.15) °C")
  expect(work("(30 C - 20 C) in F").steps[1]).toBe("(10 × 1.8) Δ°F")
  expect(work("18 deltaF in C").steps[1]).toBe("(18 ÷ 1.8) Δ°C")
})

it("localizes fractional conversion factors and statistics", () => {
  const previous = getNumberStyle()
  try {
    setNumberStyle({ decimal: ",", locale: "pt-BR" })
    expect(work("72 km/h in m/s").steps[1]).toContain("3,6")
    expect(work("0 C in K").steps[1]).toContain("273,15")
    expect(work("variance([1,2])").steps[1]).toContain("1,5")
  } finally {
    setNumberStyle(previous)
  }
})
