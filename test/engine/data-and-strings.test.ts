import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { loose, type Loose } from "../support/loose"

function value(source: string, variables = {}): Loose {
  const result = evaluateExpression(source, variables)
  expect(result.type, String(result.value)).not.toBe("error")
  return result.value
}

it("decodes escaped quotes, backslashes and newlines in strings", () => {
  expect(value(String.raw`"say \"hello\""`)).toBe('say "hello"')
  expect(value(String.raw`'it\'s fine'`)).toBe("it's fine")
  expect(value(String.raw`"a\\b"`)).toBe("a\\b")
  expect(value(String.raw`"a\nb\tc"`)).toBe("a\nb\tc")
})

it("reads CSV rows from escaped newlines, including a trailing newline", () => {
  expect(value(String.raw`read_csv("a,b\n1,2\n").head(1)`).data).toEqual([{ a: 1, b: 2 }])
})

it("tail(0) returns no rows", () => {
  expect(value("dataframe([[1], [2]]).tail(0)").data).toEqual([])
})

it.each(["head(-1)", "tail(-1)", "head(1.5)", 'tail("2")'])("rejects invalid row counts: %s", (method) => {
  expect(evaluateExpression(`dataframe([[1], [2]]).${method}`).type).toBe("error")
})

it("does not turn missing numeric CSV cells into zero", () => {
  expect(value(String.raw`read_csv("name,value\na,10\nb,\nc,20").col("value")`)).toEqual([10, 20])
  expect(
    value(String.raw`read_csv("name,value\na,10\na,\na,20").groupBy("name").agg({value: "mean"})`).data[0].value_mean,
  ).toBe(15)
})

it.each([
  'dataframe([["x", "x"], [1, 2]])',
  'dataframe([["x"], [1, 2]])',
  'dataframe([["x", "y"], [1]])',
  "dataframe([1, 2])",
  'dataframe([["x"], [1]]).groupBy("x").agg({x: "typo"})',
])("rejects malformed data operations instead of silently losing data: %s", (source) => {
  expect(evaluateExpression(source).type).toBe("error")
})

it("retains a column named __proto__", () => {
  const frame = value('dataframe([["__proto__", "x"], [5, 2]]).select(["__proto__"])')
  expect(Object.keys(frame.data[0])).toEqual(["__proto__"])
  expect(frame.data[0]["__proto__"]).toBe(5)
})

it("keeps unknown string escapes intact", () => {
  expect(value(String.raw`"\alpha"`)).toBe(String.raw`\alpha`)
})

it("reports an unterminated string ending in an escaped quote", () => {
  expect(evaluateExpression(String.raw`"unfinished\"`).type).toBe("error")
})

it("filters dataframe rows using notebook expressions", () => {
  const result = value('dataframe([["x"], [1], [3]]).filter(x > 1)')
  expect(result.data).toEqual([{ x: 3 }])
})
it("preserves schema when an operation returns no rows", () => {
  expect(value('dataframe([["x"], [1]]).head(0).select(["x"])').columns).toEqual(["x"])
})
it("preserves the schema of header-only datasets", () => {
  expect(value('dataframe([["x", "y"]]).select(["y"])').columns).toEqual(["y"])
  expect(value(String.raw`read_csv("x,y\n").select(["y"])`).columns).toEqual(["y"])
})
it("does not merge numeric and string grouping keys", () => {
  expect(value('dataframe([["key", "x"], [1, 2], ["1", 3]]).groupBy("key").agg({x: "sum"})').data).toEqual([
    { group: 1, x_sum: 2 },
    { group: "1", x_sum: 3 },
  ])
})
it("summarizes a numeric column whose first cell is missing", () => {
  const result = evaluateExpression("dataframe(rows).describe()", { rows: [{ x: null }, { x: 10 }, { x: 20 }] })
  expect(loose(result.value).x.mean).toBe(15)
})
it("preserves missing cells when selecting columns from sparse records", () => {
  expect(value('dataframe([{x: 1}, {y: 2}]).select(["x"])').data).toEqual([{ x: 1 }, { x: null }])
})
it("groups missing keys together with null keys", () => {
  expect(
    value('dataframe(rows).groupBy("key").agg({x: "sum"})', { rows: [{ key: 1, x: 2 }, { x: 3 }, { key: null, x: 4 }] })
      .data,
  ).toEqual([
    { group: 1, x_sum: 2 },
    { group: null, x_sum: 7 },
  ])
})
it("keeps all-missing numeric groups without inventing a mean or extremum", () => {
  for (const op of ["mean", "min", "max"])
    expect(value(`dataframe([["kind", "x"], ["a", ""]]).groupBy("kind").agg({x: "${op}"})`).data).toEqual([
      { group: "a", [`x_${op}`]: null },
    ])
})
it.each(['sort("missing")', 'groupBy("missing")', 'col("missing")', 'select(["missing"])'])(
  "reports unknown column in %s",
  (operation) => {
    expect(evaluateExpression(`dataframe([["x"], [1]]).${operation}`).type).toBe("error")
  },
)
