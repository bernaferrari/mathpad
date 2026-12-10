import { expect, it } from "vitest"
import { codeMask } from "../../lib/math/source"
import { findGreek, greekify } from "../../lib/notebook/greek"
import { isComparison } from "../../lib/notebook/format"
import { typesetLine } from "../../lib/notebook/mathml"
import { explainLine, prettyMath } from "../../lib/notebook/explain"

it("keeps code offsets aligned while masking both quote styles and comments", () => {
  const source = String.raw`'123' + "a\"456" + 7 // 89`
  const mask = codeMask(source)
  expect(mask.length).toBe(source.length)
  expect(mask.replace(/\s/g, "")).toBe("++7")
  expect(mask.indexOf("7")).toBe(source.indexOf("7"))
})
it("does not alter Greek names inside text or comments", () => {
  const source = String.raw`theta + 'theta' + "a\"theta" // theta`
  expect(greekify(source)).toBe(String.raw`θ + 'theta' + "a\"theta" // theta`)
  expect(findGreek(source)).toEqual([[0, 5, "θ"]])
})
it.each(["'a>b'", String.raw`"a\" > b"`, "1 // x > 2", "{flag: 1 > 0}"])(
  "does not label text or nested comparisons as a boolean expression: %s",
  (source) => {
    expect(isComparison(source)).toBe(false)
  },
)
it("typesets arrows inside strings and keeps comments out of draggable numbers", () => {
  const context = { decimal: "." as const, variables: new Set<string>() }
  const quoted = typesetLine('"A => B" =>', context)!
  expect(quoted.mathml).toContain("A =&gt; B")
  const result = typesetLine("2 + 3 // 456", context)!
  expect(result.numbers.map((n) => n.text)).toEqual(["2", "3"])
})
it("keeps quoted operators and variable names intact in shown work", () => {
  expect(prettyMath('"x*y + theta"')).toBe('"x*y + theta"')
  const work = explainLine('"x => theta" =>', { x: 5 }, {}, { type: "string", value: "x => theta" })!
  expect(work.steps[0]).toBe('"x => theta"')
})
it("does not interpret a comparison as an assignment in shown work", () => {
  const work = explainLine("x == 2 =>", { x: 2 }, {}, { type: "number", value: 1 })!
  expect(work.label).toBeUndefined()
  expect(work.steps.at(-1)).toBe("true")
})

it("treats JavaScript property names as ordinary identifier labels", () => {
  expect(greekify("constructor + toString")).toBe("constructor + toString")
  expect(findGreek("constructor + toString")).toEqual([])
  const result = typesetLine("constructor + 2", { decimal: ".", variables: new Set(["constructor"]) })!
  expect(result.mathml).toContain("<mi>constructor</mi>")
})

it("preserves scientific exponent signs in shown work", () => {
  expect(prettyMath("1e-3 + 2e+4")).toBe("1e-3 + 2e+4")
  expect(prettyMath("e - 3")).toBe("e − 3")
  expect(prettyMath("1e - 3")).toBe("1e − 3")
})
it("does not split quoted commas when expanding a function call", () => {
  const work = explainLine(
    'f("a,b", 3) =>',
    {},
    { f: { name: "f", params: ["text", "x"], body: "x * 2" } },
    { type: "number", value: 6 },
  )!
  expect(work.steps[1]).toBe("3 × 2")
})

it.each([
  ["2 * -3", "2 × −3"],
  ["x = -3", "x = −3"],
  ["f(a, -b)", "f(a, −b)"],
  ["[1, -2]", "[1, −2]"],
  ["2**3", "2^3"],
  ["2 ** -3", "2^−3"],
  ["5 % -2", "5 % −2"],
  ["a < -1", "a < −1"],
  ["a > -1", "a > −1"],
  ["50% - 2", "50% − 2"],
])("preserves operator meaning and spacing in %s", (input, expected) => {
  expect(prettyMath(input)).toBe(expected)
})
