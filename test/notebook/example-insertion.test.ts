import { expect, it } from "vitest"
import { prepareExample } from "../../lib/notebook/example-insertion"
import { parseDocument } from "../../lib/calculator"
import { searchExamples } from "../../lib/notebook/cheatsheet"

it("keeps existing values and chooses an unused suffix for repeated examples", () => {
  const example = "price = 40\nprice * (1 - 25%) =>"
  const prepared = prepareExample(example, ["price", "price_2"])
  expect(prepared.code).toBe("price_3 = 40\nprice_3 * (1 - 25%) =>")
  const doc = parseDocument(`price = 12.5\n${prepared.code}\ntotal = price * 4`)
  expect(doc.variables.price).toBe(12.5)
  expect(doc.variables.total).toBe(50)
  expect(doc.variables.price_3).toBe(40)
})
it("avoids capture by other names already used in the example", () => {
  expect(prepareExample("x = 1\nf(x_2) = x + x_2\nf(3) =>", ["x"]).code).toBe("x_3 = 1\nf(x_2) = x_3 + x_2\nf(3) =>")
})
it("renames case-insensitive function calls consistently", () => {
  const prepared = prepareExample("f(x) = x * 2\nF(4) =>", ["f"])
  expect(prepared.code).toBe("f_2(x) = x * 2\nf_2(4) =>")
})
it("preserves labels, strings, notes, method names, and image paths", () => {
  const source = 'data = 2\n{data: data}\n"data"\n// data\nframe.data\n![data](local:data)'
  expect(prepareExample(source, ["data"]).code).toBe(
    'data_2 = 2\n{data: data_2}\n"data"\n// data\nframe.data\n![data](local:data)',
  )
})
it("rewrites chart interpolations without changing chart labels", () => {
  const source = 'a = 30\n```mermaid\npie title a\n "a" : ${a}\n```'
  expect(prepareExample(source, ["a"]).code).toBe('a_2 = 30\n```mermaid\npie title a\n "a" : ${a_2}\n```')
})
it("leaves examples without definitions alone", () => {
  expect(prepareExample("price + qty =>", ["price", "qty"]).code).toBe("price + qty =>")
})
it("finds common task descriptions without requiring a function name", () => {
  expect(
    searchExamples("convert temperature")
      .flatMap((s) => s.examples)
      .some((e) => e.code.includes("68 F")),
  ).toBe(true)
  expect(
    searchExamples("equation")
      .flatMap((s) => s.examples)
      .some((e) => e.code.includes("solve(")),
  ).toBe(true)
  expect(
    searchExamples("standard deviation")
      .flatMap((s) => s.examples)
      .some((e) => e.code.includes("stdev(")),
  ).toBe(true)
})

it("algebra examples solve for x even when the notebook has already defined x", async () => {
  const { evaluateExpression } = await import("../../lib/calculator")
  const { explainLine } = await import("../../lib/notebook/explain")
  const examples = searchExamples("solve for x").flatMap((s) => s.examples)
  expect(examples.length).toBeGreaterThan(0)
  for (const example of examples) {
    const result = evaluateExpression(example.code.replace(/\s*=>\s*$/, ""), { x: 99 })
    expect(result.type).not.toBe("error")
    expect(explainLine(example.code, { x: 99 }, {}, result)?.equations).toBe(true)
  }
})
it("accepts a question mark on a task search", () => {
  expect(searchExamples("how do I convert temperature?").flatMap((s) => s.examples)).toHaveLength(1)
})

it("renames implicit multiplication references without rewriting scientific literals", () => {
  expect(prepareExample("x = 3\ne = 9\n2x + e + 1e-3 =>", ["x", "e"]).code).toBe(
    "x_2 = 3\ne_2 = 9\n2x_2 + e_2 + 1e-3 =>",
  )
})
