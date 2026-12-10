import { expect, it, vi } from "vitest"
import { notebookToMarkdown, textWithAnswers } from "../../lib/notebook/export"
import { evaluateExpression } from "../../lib/calculator"
import { formatResult } from "../../lib/notebook/format"

it("exports comparison answers as shown in the notebook without changing non-comparisons", () => {
  const text = ["x == 5 =>", "x == 6 =>", "flag = x > 3 =>", "if(x > 0, 1, 0) =>", '"a>b" =>'].join("\n")
  const values = [1, 0, 1, 1, "a>b"]
  const outcomes = values.map((value, line) => ({
    line,
    kind: "math" as const,
    result: { type: typeof value === "string" ? ("string" as const) : ("number" as const), value },
  }))
  expect(textWithAnswers(text, outcomes)).toBe(
    ["x == 5 => true", "x == 6 => false", "flag = x > 3 => true", "if(x > 0, 1, 0) => 1", '"a>b" => a>b'].join("\n"),
  )
})

it("keeps trailing comments while ignoring comment markers inside quotes", () => {
  const text = [
    "2 + 2 => // checked",
    "3 + 4 => 99    # corrected",
    '"https://example.com/#top" => // link',
    'x => "not // a comment" # actual',
    'x => "not # a comment"',
  ].join("\n")
  const values = [4, 7, "https://example.com/#top", 3, 3]
  const outcomes = values.map((value, line) => ({
    line,
    kind: "math" as const,
    result: { type: typeof value === "string" ? ("string" as const) : ("number" as const), value },
  }))
  expect(textWithAnswers(text, outcomes)).toBe(
    [
      "2 + 2 => 4 // checked",
      "3 + 4 => 7    # corrected",
      '"https://example.com/#top" => https://example.com/#top // link',
      "x => 3 # actual",
      "x => 3",
    ].join("\n"),
  )
})

it("exports complete long text, lists and table rows while keeping screen previews abbreviated", () => {
  const longText = "x".repeat(700)
  const list = Array.from({ length: 12 }, (_, i) => i + 1)
  const rows = [
    { name: "a", count: 1 },
    { name: "b", count: 2 },
  ]
  const textResult = { type: "string" as const, value: longText }
  const listResult = { type: "array" as const, value: list }
  const tableResult = { type: "table" as const, value: rows }
  expect(formatResult(textResult)).toContain("…")
  expect(formatResult(listResult)).toContain("…")
  expect(formatResult(tableResult)).toBe("table · 2 rows")
  const exported = textWithAnswers("long =>\nlist =>\nrows =>", [
    { line: 0, kind: "math", result: textResult },
    { line: 1, kind: "math", result: listResult },
    { line: 2, kind: "math", result: tableResult },
  ])
  expect(exported).toBe(
    `long => ${longText}\nlist => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]\nrows => [{ name: a, count: 1 }, { name: b, count: 2 }]`,
  )
})

it("labels dataframe summaries when full table contents are unavailable", () => {
  const result = { type: "dataframe" as const, value: { __custom_type: "display", text: "DataFrame(2 rows)" } }
  expect(textWithAnswers("df =>", [{ line: 0, kind: "math", result }])).toBe(
    "df => DataFrame(2 rows) (table contents omitted)",
  )
})

it("rejects exports above the total output budget with a clear error", () => {
  const result = { type: "string" as const, value: "x".repeat(800_000) }
  expect(() =>
    textWithAnswers(
      Array(6).fill("x =>").join("\n"),
      Array.from({ length: 6 }, (_, line) => ({ line, kind: "math" as const, result })),
    ),
  ).toThrow(/export.*too large/i)
})

it("bounds matrix previews while preserving all rows in exports", () => {
  const matrix = Array.from({ length: 20 }, (_, i) => [i, i + 1])
  const result = { type: "table" as const, value: matrix }
  const preview = formatResult(result)
  expect(preview).toContain("20 rows")
  expect(preview).not.toContain("[19, 20]")
  const exported = textWithAnswers("matrix =>", [{ line: 0, kind: "math", result }])
  expect(exported).toContain("[19, 20]")
  expect(exported).not.toContain("…")
})

it("keeps the precision of rounded and searched answers in text and LaTeX exports", () => {
  const rows = ["1/4", "1/3", "sqrt(2)", 'solve("exp(x) - 2 = 0")']
  const text = rows.map((expression) => expression + " =>").join("\n")
  const outcomes = rows.map((source, line) => ({ line, kind: "math" as const, result: evaluateExpression(source) }))
  expect(textWithAnswers(text, outcomes)).toBe(
    [
      "1/4 => 0.25",
      "1/3 => ≈ 0.3333",
      "sqrt(2) => ≈ 1.4142",
      'solve("exp(x) - 2 = 0") => x ≈ 0.6931 · Numerical search may miss other roots',
    ].join("\n"),
  )
  const latex = notebookToMarkdown(text, outcomes)
  expect(latex).toContain(" = 0.25")
  expect(latex).toContain(" \\approx 0.3333")
  expect(latex).toContain(" \\approx 1.4142")
  expect(latex).toContain("\\text{Numerical search may miss other roots}")
})

it("finishes a small export after a scheduling delay and still bounds long exports", () => {
  const timer = vi.spyOn(performance, "now")
  try {
    timer.mockReturnValueOnce(0).mockReturnValue(2000)
    expect(textWithAnswers("2 + 2 =>", [{ line: 0, kind: "math", result: { type: "number", value: 4 } }])).toBe(
      "2 + 2 => 4",
    )
    timer.mockReturnValueOnce(0)
    expect(() => textWithAnswers(Array(150).fill("# Notes").join("\n"), [])).toThrow(/export took too long/i)
  } finally {
    timer.mockRestore()
  }
})

it("exports notebook source with separator, precision and grouping intact", () => {
  const expressions = [
    "max(1,234)",
    "1234567890123456-1234567890123455",
    "(2^3)^2",
    "asin(1)",
    "sum(x+1,x,1,3)",
    "5 mod (3 mod 2)",
  ]
  const text = expressions.map((expression) => expression + " =>").join("\n")
  const md = notebookToMarkdown(
    text,
    expressions.map((expression, line) => ({ kind: "math", line, result: evaluateExpression(expression) })),
  )
  expect(md).toContain("\\max(1, 234) = 234")
  expect(md).toContain("1234567890123456 - 1234567890123455 = 1")
  expect(md).toContain("\\left(2^{3}\\right)^{2} = 64")
  expect(md).toContain("\\arcsin(1)")
  expect(md).toContain("\\sum_{x=1}^{3} (x + 1) = 9")
  expect(md).toContain("5 \\bmod \\left(3 \\bmod 2\\right) = 0")
})
