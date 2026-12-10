import { afterEach, describe, expect, it } from "vitest"
import { notebookFromCsv } from "../../lib/notebook/csv-import"
import { MathEngine } from "../../lib/math-engine"
import { setNumberStyle } from "../../lib/notebook/locale"
import { loose } from "../support/loose"

function evaluate(text: string) {
  const lines = text.split("\n")
  return new MathEngine().process({
    textContent: text,
    descendants(fn: (node: any, pos: number) => void) {
      let pos = 0
      for (const line of lines) {
        fn({ type: { name: "paragraph" }, textContent: line }, pos)
        pos += line.length + 2
      }
    },
  }).doc
}

afterEach(() => setNumberStyle({ locale: "en-US", decimal: "." }))

describe("CSV notebooks", () => {
  it.each([".", ","] as const)("creates runnable statistics with %s decimals and excludes missing cells", (decimal) => {
    setNumberStyle({ locale: decimal === "." ? "en-US" : "de-DE", decimal })
    const notebook = notebookFromCsv("lab-results.csv", "sample,value\nA,1.5\nB,\nC,4.5")
    expect(notebook.title).toBe("lab results")
    const doc = evaluate(notebook.text)
    expect([...doc.errors.values()]).toEqual([])
    const results = [...doc.results.values()]
    expect(results.filter((result) => result.type === "error")).toEqual([])
    expect(results.slice(-4).map((result) => result.value)).toEqual([2, 3, 1.5, 4.5])
  })

  it("preserves quoted commas, multiline cells, quotes, Unicode and backslashes", () => {
    const notebook = notebookFromCsv("notes.csv", 'label,value\r\n"Ana, β",2\r\n"line 1\nline ""2"" \\x",4')
    const doc = evaluate(notebook.text)
    expect([...doc.errors.values()]).toEqual([])
    const table = [...doc.results.values()].find((result) => result.type === "dataframe")!
    expect(loose(table.value).data).toEqual([
      { label: "Ana, β", value: 2 },
      { label: 'line 1\nline "2" \\x', value: 4 },
    ])
  })

  it("evaluates a local file with a colon in its first header", () => {
    const doc = evaluate(notebookFromCsv("lab.csv", "Time: seconds,Distance\n1,5").text)
    expect([...doc.errors.values()]).toEqual([])
    expect([...doc.results.values()].slice(-4).map((result) => result.value)).toEqual([1, 1, 1, 1])
  })

  it("accepts semicolon-delimited CSV and a byte-order mark", () => {
    const doc = evaluate(notebookFromCsv("data.csv", "\uFEFFname;score\nAna;10\nBo;20").text)
    expect([...doc.errors.values()]).toEqual([])
    expect([...doc.results.values()].slice(-3).map((result) => result.value)).toEqual([15, 10, 20])
  })

  it.each([
    ["a,a\n1,2", /unique/],
    ["a, \n1,2", /nonempty/],
    ["a,b\n1,2,3", /same number/],
    ['a,b\n"unterminated,2', /read CSV/],
    ["a,b", /data row/],
    ["a,b\n1,\u0000", /control/],
    ["a,b\n" + "x".repeat(80_001), /too large/],
  ])("rejects invalid input before creating a notebook", (source, error) => {
    expect(() => notebookFromCsv("bad.csv", source as string)).toThrow(error as RegExp)
  })

  it("does not suggest numeric summaries for text columns", () => {
    const notebook = notebookFromCsv("names.csv", "first,last\nAna,Silva\nBo,Lee")
    expect(notebook.text).not.toContain("mean(values)")
    expect([...evaluate(notebook.text).errors.values()]).toEqual([])
  })
})
