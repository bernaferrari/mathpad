import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"

const functions = {
  f: { name: "f", params: ["x"], body: "x^2 + 1" },
  g: { name: "g", params: ["t"], body: "f(t) + f(t + 1)" },
}

function working(source: string) {
  const result = evaluateExpression(source, {}, false, functions)
  expect(result.type).toBe("number")
  return explainLine(source + " =>", {}, functions, result)!
}

describe("exact intermediate equalities", () => {
  it("reduces grouped branches together in the order the engine parsed", () => {
    expect(working("2 + 3 * (4 + 5) - 6 / 2").steps.slice(1)).toEqual(["2 + 3 × 9 − 3", "2 + 27 − 3", "29 − 3", "26"])
    expect(working("sqrt(3^2 + 4^2) + abs(-4)").steps.slice(1)).toEqual([
      "sqrt(9 + 16) + 4",
      "sqrt(25) + 4",
      "5 + 4",
      "9",
    ])
  })
  it("teaches common denominators and the reciprocal rule before projecting a decimal", () => {
    expect(working("1/2+1/3").steps.slice(1)).toEqual(["3 ÷ 6 + 2 ÷ 6", "(3 + 2) ÷ 6", "5 ÷ 6", "0.8333"])
    expect(working("1/2+1/3").approximate).toBe(true)
    expect(working("(1/3) / (2/3)").steps).toContain("(1 ÷ 3) × (3 ÷ 2)")
    expect(working("(1/3) * (2/5)").steps).toContain("(1 × 2) ÷ (3 × 5)")
  })
  it("shows the updated base of repeated discounts", () => {
    const steps = working("100 - 10% - 10%").steps
    expect(steps).toContain("90 − (90 × 0.1)")
    expect(steps.at(-1)).toBe("81")
  })
  it("expands nested definitions with independent argument scopes", () => {
    expect(working("g(2)").steps).toContain("5 + 10")
    expect(working("f(2+3)").steps).toEqual(["f(2 + 3)", "f(5)", "5^2 + 1", "25 + 1", "26"])
    expect(working("f(5) + f(3)").steps).toContain("26 + 10")
  })
  it.each([
    "1/3 + 1/6",
    "2 - (1/3 + 1/4)",
    "2^(2+1)^2",
    "sqrt(16 + 9) * 2",
    "g(3)",
    "f(-2) + f(3)",
    "10% + (10+10)%",
    "100 - 10% - 10%",
    "(10% + 20%) + (30+10)%",
    "50 + (5 + 5)%",
    "(1/2 - 3/4) / (1/3 + 4/5)",
    "((2+3)^2 - 2 * (10-7)) / 2",
  ])("keeps every intermediate expression equal to %s", (source) => {
    const original = evaluateExpression(source, {}, false, functions)
    const { steps } = working(source)
    expect(steps.length).toBeGreaterThan(2)
    for (const step of steps.slice(1, -1)) {
      const code = step.replaceAll("÷", "/").replaceAll("×", "*").replaceAll("−", "-")
      expect(evaluateExpression(code, {}, false, functions).value, step).toEqual(original.value)
    }
  })
  it("budgets operations and rendered rows instead of rejecting long source spellings", () => {
    expect(working("2 +" + " ".repeat(300) + "3 * 4").steps[1]).toBe("2 + 12")
    const long = working(Array(100).fill("1").join("+"))
    const many = working(Array(22).fill("1").join("+"))
    expect(many.steps).toHaveLength(22)
    expect(many.steps[15]).toMatch(/^16 /)
    expect(long.steps.at(-1)).toBe("100")
  })
})
