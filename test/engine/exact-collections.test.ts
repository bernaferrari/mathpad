import { expect, it } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"

it.each([
  ["sum([1e16 + 1, -1e16])", 1],
  ["dot([1e16 + 1, 1e16], [1, -1])", 1],
  ["dot([1/3, 1/6], [1, 1]) * 6", 3],
  ["[1e16 + 1, -1e16] | sum", 1],
  ["det([[1, 1], [1, 1 + 1e-16]])", 1e-16],
  ["det([[0, 1/3, 0], [1/2, 0, 0], [0, 0, 1/5]]) * 30", -1],
  ["det([[1/3, 1/3], [2/3, 2/3]])", 0],
  ["[1/7, 1/3][0] * 7", 1],
])("keeps %s exact", (source, value) => {
  expect(evaluateExpression(source)).toMatchObject({ type: "number", value })
})

it("retains exact entries through notebook aliases, indexing and redefinitions", () => {
  const { variables } = parseDocument("m = [[1e16 + 1, 1/3], [-1e16, 2/3]]\ncopy = m\nrow = copy[0]\nm = [[0]]")
  expect(evaluateExpression("row[0] - 1e16", variables).value).toBe(1)
  expect(evaluateExpression("row[1]", variables).exact).toEqual({ kind: "fraction", fraction: ["1", "3"] })
  expect(evaluateExpression("dot(row, [1, 3]) - 1e16", variables).value).toBe(2)
  expect(evaluateExpression("sum(copy) - 1", variables).value).toBe(1)
  expect(evaluateExpression("det(copy) - 1e16", variables).exact).toEqual({ kind: "fraction", fraction: ["2", "3"] })
})

it("keeps exact entries in a mixed list without treating rounded entries as exact", () => {
  const { variables } = parseDocument('items = [1e16 + 1, "a", exp(1e-30)]\npart = items[[0, 2]]')
  expect(evaluateExpression("part[0] - 1e16", variables).value).toBe(1)
  expect(evaluateExpression("part[1]", variables).exact).toBeUndefined()
  expect(evaluateExpression("items[1]", variables).value).toBe("a")
})

it("retains entries through array arithmetic, selection, and matrix products", () => {
  const { variables, functions } = parseDocument(
    [
      "v = [1e16, 1/7]",
      "v += [1, 2/7]",
      "row = take(v, 2)",
      "m = matmul([[1e16 + 1, -1e16]], [[1], [1]])",
      "f(list) = dot(list, [0, 7])",
    ].join("\n"),
  )
  expect(evaluateExpression("first(row) - 1e16", variables).value).toBe(1)
  expect(evaluateExpression("f(row)", variables, false, functions).value).toBe(3)
  expect(evaluateExpression("transpose(m)[0][0]", variables).value).toBe(1)
})

it("uses ordinary validation and approximate calculations when needed", () => {
  for (const expression of ["det([])", "det([[1, 2], [3]])", "dot([1],[1,2])", "[1][3]"]) {
    expect(evaluateExpression(expression).type).toBe("error")
  }
  expect(evaluateExpression("dot([exp(0.1), 0], [1, 1])").value).toBe(Math.exp(0.1))
  const { variables, functions } = parseDocument('box(x) = [x, "a"]\nitems = box(exp(1e-30))')
  expect(evaluateExpression("items[0] / 3", variables, false, functions).exact).toBeUndefined()
})
