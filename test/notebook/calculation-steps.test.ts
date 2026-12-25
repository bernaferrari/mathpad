import { describe, expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"
import { getNumberStyle, setNumberStyle } from "../../lib/notebook/locale"
import { workToLatex } from "../../lib/notebook/latex"

function work(source: string, definitions = "") {
  const { variables } = parseDocument(definitions)
  const result = evaluateExpression(source, variables)
  expect(result.type).not.toBe("error")
  return explainLine(source + " =>", variables, {}, result)!
}

describe("everyday working", () => {
  it("uses the original amount as the base of relative percentages", () => {
    expect(work("150 + 10%").steps).toEqual(["150 + 10%", "150 + (150 × 0.1)", "150 + 15", "165"])
    expect(work("price - 25%", "price = 150").steps.slice(-3)).toEqual(["150 − (150 × 0.25)", "150 − 37.5", "112.5"])
    expect(work("20% of 150").steps).toEqual(["20% of 150", "150 × 0.2", "30"])
    expect(work("150 * 20%").steps[1]).toBe("150 × 0.2")
    expect(work("10% + 20%").steps).toEqual(["10% + 20%", "0.1 + 0.2", "0.3"])
  })

  it("follows the parser's grouping and keeps reductions exact", () => {
    expect(work("2 + 3 * 4").steps).toEqual(["2 + 3 × 4", "2 + 12", "14"])
    expect(work("(2 + 3) * 4").steps[1]).toBe("5 × 4")
    expect(work("2^3^2").steps[1]).toBe("2^9")
    expect(work("0.1 * 3 + 1").steps[1]).toBe("0.3 + 1")
    expect(work("1 / 3 + 1").steps).not.toContain("0.3333 + 1")
  })

  it("preserves exact named values inside a local scope and makes implicit products explicit", () => {
    expect(work("sum(a*i, i, 1, 3)", "a = 1/3\ni = 7").steps).toEqual([
      "sum(a × i, i, 1, 3)",
      "sum((1 ÷ 3) × i, i, 1, 3)",
      "2",
    ])
    expect(work("(4+2)x", "x = 5").steps[1]).toBe("(4 + 2) × 5")
  })

  it("never multiplies a rounded substitution as if it were exact", () => {
    expect(work("a * 10000", "a = sin(1)").steps).toEqual(["a × 10000", "8,414.7098"])
    expect(work("q * 3", "q = 1 km / 3").steps).toEqual(["q × 3", "1 km"])
  })

  it("uses the unit registry for conversion factors, preserving the approximation sign in exports", () => {
    const miles = work("5 km in miles")
    expect(miles.steps[1]).toBe("(5 ÷ 1.609344) mi")
    expect(miles.notes?.[1]).toBe("1 mi = 1.609344 km")
    expect(miles.approximate).toBe(true)
    expect(workToLatex(miles)).toContain("\\approx")
    expect(work("1 km in m").steps[1]).toBe("(1 × 1000) m")
    expect(work("68 F in C").steps[1]).toBe("((68 − 32) × 5 ÷ 9) °C")
  })

  it("shows how to calculate a mean and find the middle pair of an even list", () => {
    expect(work("mean([2,4,6])").steps).toEqual(["mean([2,4,6])", "(2 + 4 + 6) ÷ 3", "12 ÷ 3", "4"])
    expect(work("mean(scores)", "scores = [8, 9, 10]").steps[1]).toBe("(8 + 9 + 10) ÷ 3")
    expect(work("median([9,1,7,5])").steps.slice(1)).toEqual(["median([1, 5, 7, 9])", "(5 + 7) ÷ 2", "6"])
    expect(work("sum([2,4,6])").steps[1]).toBe("2 + 4 + 6")
    expect(work("sum(i, i, 1, 3)", "i = 10").steps).not.toContain("10 + 10 + 1 + 3")
    expect(work("mean([1,2,3,4,5,6,7,8,9])").steps.slice(1)).toEqual(["(6 + 15 + 24) ÷ 9", "45 ÷ 9", "5"])
  })

  it("writes intermediate decimals in the notebook's number style", () => {
    const previous = getNumberStyle()
    try {
      setNumberStyle({ decimal: ",", locale: "pt-BR" })
      expect(work("150 + 10%").steps[1]).toBe("150 + (150 × 0,1)")
      expect(work("5 km in miles").steps[1]).toBe("(5 ÷ 1,609344) mi")
    } finally {
      setNumberStyle(previous)
    }
  })
})
