import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"

const functions = {
  twice: { name: "twice", params: ["x"], body: "x * 2" },
  plus: { name: "plus", params: ["x", "y"], body: "x + y" },
}

it.each([
  ["3 | twice", 6],
  ["3 | twice()", 6],
  ["3 | plus(4)", 7],
])("pipes into custom functions: %s", (source, expected) => {
  expect(evaluateExpression(source as string, {}, false, functions).value).toBe(expected)
})

it("calls a custom function passed through a variable", () => {
  const alias = evaluateExpression("twice", {}, false, functions).value
  expect(evaluateExpression("alias(4)", { alias }, false, functions).value).toBe(8)
})

it.each([
  "map([])",
  "filter([])",
  "[] | map()",
  "[] | filter()",
  "map([1], it, 3)",
  "[1] | filter(it, 3)",
  "if(1, 2, 3, 4)",
])("rejects missing or extra arguments: %s", (source) => {
  expect(evaluateExpression(source).type).toBe("error")
})

it.each(["pow(2, 3, 4)", "length([1], 2)", "sort([3,1], 0, 4)", "today(1)", 'simplify("2x", 3)'])(
  "does not silently ignore arguments to %s",
  (source) => {
    expect(evaluateExpression(source).type).toBe("error")
  },
)

it.each([
  ["false && 1/0", 0],
  ["true || missing", 1],
  ["2 && 3", 1],
  ["0 || 5", 1],
])("short circuits %s", (source, expected) => {
  const result = evaluateExpression(String(source))
  expect(result.type).not.toBe("error")
  expect(result.value).toBe(expected)
})

it("reads the row count of a dataframe", () => {
  expect(evaluateExpression("dataframe([[1], [2]]).length").value).toBe(2)
})

it("keeps custom-function arity checking for pipes", () => {
  expect(evaluateExpression("3 | plus", {}, false, functions).value).toMatch(/expects 2/)
})

it("supports aliases in both pipe forms", () => {
  const alias = evaluateExpression("twice", {}, false, functions).value
  for (const source of ["4 | alias", "4 | alias()"])
    expect(evaluateExpression(source, { alias }, false, functions).value).toBe(8)
})

it("keeps the recursion limit when a function calls itself through a pipe", () => {
  const result = evaluateExpression("loop(1)", {}, false, { loop: { name: "loop", params: ["x"], body: "x | loop" } })
  expect(result.type).toBe("error")
  expect(result.value).toMatch(/stack|limit|depth/i)
})

it("ignores equation signs inside comments", () => {
  expect(evaluateExpression("2 + 2 // note = example").value).toBe(4)
  expect(evaluateExpression("2 + 2 # note = example").value).toBe(4)
})

it("ignores equation signs inside strings containing escaped quotes", () => {
  expect(evaluateExpression(String.raw`"say \"x = 2\""`).value).toBe('say "x = 2"')
})
