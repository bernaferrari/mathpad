import { evaluateExpression } from "../../lib/calculator"
import { explainLine } from "../../lib/notebook/explain"
import { describe, expect, it } from "vitest"
import { closestName, editDistance } from "../../lib/notebook/did-you-mean"
import { explainSolve } from "../../lib/notebook/solve-steps"
import { workToLatex } from "../../lib/notebook/latex"

describe("did you mean", () => {
  it("measures typos including swaps", () => {
    expect(editDistance("sped", "speed")).toBe(1)
    expect(editDistance("sepd", "sped")).toBe(1)
    expect(editDistance("mena", "mean")).toBe(1)
  })

  it("suggests the closest known name", () => {
    expect(closestName("sped", ["speed", "time", "dist"])).toBe("speed")
    expect(closestName("Speed", ["speed"])).toBe("speed")
    expect(closestName("sqr", ["sqrt", "sin"])).toBe("sqrt")
    expect(closestName("velocity", ["speed", "time"])).toBeNull()
    // Single letters are symbols, not misspellings — only a case slip counts.
    expect(closestName("x", ["y"])).toBeNull()
    expect(closestName("s", ["v"])).toBeNull()
    expect(closestName("a", ["A"])).toBe("A")
    expect(closestName("mass", ["max", "mean"])).toBeNull()
    expect(closestName("veloctiy", ["velocity"])).toBe("velocity")
    expect(closestName("speed", ["speed"])).toBeNull()
  })
})

describe("solve, step by step", () => {
  it("linear: subtract, then divide", () => {
    expect(explainSolve("2x + 3 = 11")?.steps).toEqual(["2x + 3 = 11", "2x = 11 − 3", "2x = 8", "x = 8 ÷ 2", "x = 4"])
    expect(explainSolve("2x + 3 = 11")?.notes).toEqual([undefined, "subtract 3", undefined, "divide by 2", undefined])
  })

  it("linear with x on both sides and brackets", () => {
    expect(explainSolve("5x - 2 = 3x + 6")?.steps.at(-1)).toBe("x = 4")
    expect(explainSolve("2(x + 1) = 8")?.steps.at(-1)).toBe("x = 3")
    expect(explainSolve("3x - 7 = 11")?.notes[1]).toBe("add 7")
  })

  it("uses values already defined in the notebook", () => {
    expect(explainSolve("a*x + 1 = 7", { a: 2 })?.steps.at(-1)).toBe("x = 3")
  })

  it("clears fractions on both sides before collecting terms", () => {
    const work = explainSolve("x/3 + 1/2 = 5/2")!
    expect(work.steps).toEqual([
      "x ÷ 3 + 1 ÷ 2 = 5 ÷ 2",
      "2x + 3 = 15",
      "2x = 15 − 3",
      "2x = 12",
      "x = 12 ÷ 2",
      "x = 6",
    ])
    expect(work.notes[1]).toContain("multiply both sides by 6")
    expect(explainSolve("x/3 = 2")?.steps).toEqual(["x ÷ 3 = 2", "x = 6"])
    expect(explainSolve("x^2/3 - 1 = 0")?.steps).toContain("x² − 3 = 0")
  })

  it("falls back to the solved roots when scaling would erase a discriminant term", () => {
    const source = "solve(x^2 + 1e-10*x = 1, x)"
    const work = explainLine(source, {}, {}, evaluateExpression(source))!
    expect(work.steps.at(-1)).toContain("x ≈")
    expect(work.notes).not.toContain("discriminant")
  })

  it("quadratic: standard form, discriminant, formula", () => {
    expect(explainSolve("x^2 - 5x + 6 = 0")?.steps).toEqual([
      "x² − 5x + 6 = 0",
      "a = 1, b = −5, c = 6",
      "Δ = b² − 4ac = (−5)² − 4 × 1 × 6 = 1",
      "x = (−b ± √Δ) ÷ (2a) = (5 ± 1) ÷ 2",
      "x = 2 or x = 3",
    ])
  })

  it("no real roots says so", () => {
    expect(explainSolve("x^2 + 1 = 0")?.steps.at(-1)).toBe("Δ < 0, so there are no real solutions")
  })

  it("declines what it can't explain honestly", () => {
    expect(explainSolve("x^3 = 8")).toBeNull()
    expect(explainSolve("sin(x) = 0.5")).toBeNull()
    expect(explainSolve("x + y = 3")).toBeNull()
  })
})

describe("mini graphs", () => {
  it("draws a function's shape and caches by what it depends on", async () => {
    const { sparkline, dependencyKey } = await import("../../lib/notebook/sparkline")
    const fns = {
      f: { name: "f", params: ["x"], body: "x^2 + k" },
      g: { name: "g", params: ["x"], body: "2 * f(x)" },
    }
    const s = sparkline("f", { k: 1 }, fns)!
    expect(s.path.startsWith("M")).toBe(true)
    expect(s.axisY).toBeNull() // x² + 1 never touches y = 0
    expect(sparkline("g", { k: -4 }, fns)!.axisY).not.toBeNull()
    // g depends on k through f; an unrelated value doesn't matter.
    expect(dependencyKey("g", { k: 1, other: 5 }, fns)).toBe(dependencyKey("g", { k: 1, other: 9 }, fns))
    expect(dependencyKey("g", { k: 1 }, fns)).not.toBe(dependencyKey("g", { k: 2 }, fns))
  })
})

it.each(['solve("x^2=9",x)', 'solve("x^2=9","x")', "solve(x^2=9,x)", 'solve(x^2=9,"x")'])(
  "explains the same equation regardless of quotes in %s",
  (source) => {
    const result = evaluateExpression(source)
    const work = explainLine(source, {}, {}, result)
    expect(work?.notes).toContain("discriminant")
    expect(work?.steps.at(-1)).toBe("x = −3 or x = 3")
  },
)

it("uses the same approximation marks on worked and displayed roots", () => {
  for (const source of ['solve("x^2=2")', "x^2=2"]) {
    const work = explainLine(source, {}, {}, evaluateExpression(source))!
    expect(work.steps.at(-1)).toBe("x ≈ −1.4142 or x ≈ 1.4142")
    expect(work.steps.at(-2)).toContain("√(8)")
  }
  const source = 'solve("3x=1")'
  expect(explainLine(source, {}, {}, evaluateExpression(source))?.steps.at(-1)).toBe("x ≈ 0.3333")
})

it("keeps rounded complex solutions approximate when copying the working", () => {
  const source = "solve(x^2 + 2 = 0, x)"
  const work = explainLine(source, {}, {}, evaluateExpression(source))!
  expect(work.steps.at(-1)).toBe("x ≈ −1.4142i or x ≈ 1.4142i")
  const tex = workToLatex(work)
  expect(tex.match(/\\approx/g)).toHaveLength(2)
  expect(tex).toContain("\\pm i\\sqrt{8}")
  expect(tex).not.toMatch(/[≈±√]/)
})
