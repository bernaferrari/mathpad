import { expect, it } from "vitest"
import { evaluateExpression } from "../../../lib/calculator"
import { formatAnswer } from "../../../lib/notebook/format"
import { explainLine } from "../../../lib/notebook/explain"
import reference from "./polynomial-roots.json"

it.each(Object.entries(reference))("isolates every distinct real root of %s", (expression, expected) => {
  for (const arg of [`"${expression} = 0"`, `${expression} = 0`]) {
    const result = evaluateExpression(`solve(${arg},x)`)
    if (!expected.length) {
      expect(result.type).toBe("error")
      expect(result.value).toBe("No real solutions")
      continue
    }
    expect(result.isolation?.count).toBe(expected.length)
    const roots = Array.isArray(result.value) ? result.value : [result.value]
    expect(roots).toHaveLength(expected.length)
    expected.forEach((root, i) => {
      expect(Math.abs(roots[i] - root)).toBeLessThanOrEqual(Number.EPSILON * Math.abs(root))
      const [lo, hi] = result.isolation!.intervals[i]
      expect(root).toBeGreaterThanOrEqual(lo)
      expect(root).toBeLessThanOrEqual(hi)
    })
    expect(result.notice).toBeUndefined()
  }
})

it("keeps the count when a starting guess selects one result", () => {
  const source = 'solve("x^4 = 16", x, -1.9)'
  const result = evaluateExpression(source)
  expect(result.value).toBe(-2)
  expect(result.isolation?.count).toBe(2)
  expect(explainLine(source, {}, {}, result)?.notes?.at(-1)).toContain("nearest")
})

it("shows power inversion and distinguishes exact from approximate roots", () => {
  for (const [eq, answer] of [
    ["x^3=8", "x = 2"],
    ["x^3=2", "x ≈ 1.2599"],
  ]) {
    const source = `solve("${eq}")`
    const result = evaluateExpression(source)
    expect(formatAnswer(source, result)).toBe(answer)
    const work = explainLine(source, {}, {}, result)
    expect(work?.steps.at(-1)).toBe(answer)
    expect(work?.notes).toContain("Take the cube root of both sides")
  }
})
