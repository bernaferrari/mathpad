import { afterEach, expect, it, vi } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { MathEngine } from "../../lib/math-engine"
import { explainLine } from "../../lib/notebook/explain"
import { cachedSparkline, sparkline } from "../../lib/notebook/sparkline"
import { convertSource, delocalize, setNumberStyle } from "../../lib/notebook/locale"
import { decodeNotebook, encodeNotebook } from "../../lib/notebook/share"
import { buildBackup, parseBackup } from "../../lib/notebook/backup"

afterEach(() => setNumberStyle({ locale: "en-US", decimal: "." }))
it("legal variable names never switch the evaluator into a different API", () => {
  const lines = ["variables = 2", "customFunctions = 3", "a = 4 =>", "variables + customFunctions =>"]
  const result = new MathEngine().process({
    textContent: lines.join("\n"),
    descendants(visit) {
      lines.forEach((text, pos) => visit({ type: { name: "paragraph" }, textContent: text }, pos))
    },
  })
  expect([...result.doc.results.values()].map((result) => result.value)).toEqual([4, 5])
})
it("work preserves property names, object keys and scientific literals", () => {
  const functions = { f: { name: "f", params: ["x"], body: "obj.x + x + 1e3" } }
  const work = explainLine(
    "f(2) =>",
    { e3: 7 },
    functions,
    evaluateExpression("f(2)", { obj: { x: 10 } }, false, functions),
  )!
  expect(work.steps[1]).toBe("obj.x + 2 + 1e3")
  expect(explainLine("{x: x}.x =>", { x: 2 }, {}, { type: "number", value: 2 })?.steps).toContain("{x: 2}.x")
})
it("calculus strings cannot retain an old graph after a global changes", () => {
  const functions = { f: { name: "f", params: ["x"], body: 'deriv("a*x^2", x)' } }
  using clock = vi.spyOn(Date, "now")
  clock.mockReturnValue(0)
  const original = cachedSparkline("f", { a: 1 }, functions)
  const changed = cachedSparkline("f", { a: -1 }, functions)
  expect(original).not.toBeNull()
  expect(changed).not.toEqual(original)
  expect(changed).toEqual(sparkline("f", { a: -1 }, functions))
})
it.each([".", ","] as const)("sharing preserves values from %s grammar", async (decimal) => {
  setNumberStyle({ locale: decimal === "." ? "en-US" : "de-DE", decimal })
  const source = decimal === "." ? "sum([1,2])" : "sum([1;2])"
  const encoded = await encodeNotebook({ title: "Sum", text: source, decimal })
  const other = decimal === "." ? "," : "."
  setNumberStyle({ locale: other === "." ? "en-US" : "de-DE", decimal: other })
  const decoded = await decodeNotebook(encoded)
  expect(evaluateExpression(delocalize(decoded!.text)).value).toBe(3)
})
it("backup parsing retains each notebook's grammar for restoration", () => {
  const notebook = {
    id: "n",
    title: "N",
    text: "sum([1,2])",
    decimal: "." as const,
    updatedAt: new Date().toISOString(),
  }
  const backup = buildBackup([notebook], {})
  setNumberStyle({ locale: "de-DE", decimal: "," })
  const restored = parseBackup(JSON.stringify(backup))!.notebooks[0]
  expect(restored.decimal).toBe(".")
  expect(evaluateExpression(delocalize(convertSource(restored.text, restored.decimal!, ","))).value).toBe(3)
})
it("number grammar conversion preserves prose, images, quoted strings and diagrams", () => {
  const text = '# 1.2\n// 1.2\n![1.2](https://example.com/1.2.png)\n```mermaid\na[1.2]\n```\nsum([1,2.5]) + len("1.2")'
  const converted = convertSource(text, ".", ",")
  expect(converted).toContain('sum([1;2,5]) + len("1.2")')
  expect(convertSource(converted, ",", ".")).toBe(text)
})

it("rejects shares and saved notebooks without number grammar", async () => {
  const { isNotebook } = await import("../../lib/notebook/storage")
  const { backupNotebook } = await import("../../lib/notebook/backup")
  const notebook = { id: "n", title: "N", text: "sum([1,2])", updatedAt: new Date().toISOString() }
  expect(isNotebook(notebook)).toBe(false)
  expect(backupNotebook(notebook)).toBeNull()
  const payload = "0" + btoa(JSON.stringify({ t: "N", x: notebook.text })).replace(/=+$/, "")
  expect(await decodeNotebook(payload)).toBeNull()
})

it("resolves a notebook function before a built-in alias in both call forms", () => {
  const functions = { average: { name: "average", params: ["x"], body: "x + 10" } }
  for (const expression of ["average(2)", "2 | average", "2 | average()"]) {
    expect(evaluateExpression(expression, {}, false, functions).value).toBe(12)
  }
  expect(evaluateExpression("average([2, 4])").value).toBe(3)
  expect(evaluateExpression("[2, 4] | average").value).toBe(3)
  expect(evaluateExpression("derivative(x^2, 3)").value).toBe(6)
})

it.each([
  "det([1, 2; 3, 4])",
  "det([1.5, 2; 3, 4;])",
  'det([sum([1, 2]), 3; len("[;]"), 4])',
  "det([1, 2; 3, det([5, 6; 7, 8])])",
])("preserves matrix rows through both decimal conventions: %s", (source) => {
  const original = evaluateExpression(source)
  expect(original.type).toBe("number")
  const comma = convertSource(source, ".", ",")
  expect(evaluateExpression(delocalize(comma, ",")).value).toBe(original.value)
  expect(evaluateExpression(convertSource(comma, ",", ".")).value).toBe(original.value)
})
