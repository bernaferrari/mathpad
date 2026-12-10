import { describe, expect, it } from "vitest"
import { lineKind } from "../../lib/notebook/lines"
import { MathEngine } from "../../lib/math-engine"

describe("plain-language notebook lines", () => {
  it.each([
    "My notes",
    "The answer should be = 42",
    "Anotações da aula",
    "Resumo da prova = 42",
    "Some notes.",
    "// 2 + 2 = 5",
  ])("recognizes a note: %s", (text) => expect(lineKind(text)).toBe("note"))
  it.each([
    "total   = 42",
    "x + y = 2",
    "f(x) = x^2",
    'message = "The answer = 42"',
    "what is 2+2 =>",
    "area of circle radius 10 =>",
    "5 km in miles =>",
    "distance in miles",
    "pi rad",
    "Some words =>",
    "Some notes + 4",
  ])("preserves a calculation: %s", (text) => expect(lineKind(text)).toBe("math"))

  it("skips notes without changing assignments or natural-language results", () => {
    const lines = [
      "The answer should be = 42",
      "total   = 42",
      'message = "The answer = 42"',
      "what is 2+2 =>",
      "total =>",
      "5 km in miles =>",
    ]
    const doc = {
      descendants(fn: (node: any, pos: number) => void) {
        lines.forEach((text, i) => fn({ type: { name: "paragraph" }, textContent: text }, i))
      },
    }
    const result = new MathEngine().process(doc as any).doc
    expect(result.errors.size).toBe(0)
    expect(result.variables.total).toBe(42)
    expect(result.variables.message).toBe("The answer = 42")
    expect(result.results.get(3)?.value).toBe(4)
    expect(result.results.get(4)?.value).toBe(42)
    expect(result.results.get(5)?.type).not.toBe("error")
  })
})

describe("interpolation in prose keeps the line a note at every keystroke", () => {
  const full = "thanks for your ${range} seconds"
  const start = "thanks for your"
  // Every successive prefix while typing the sentence — the kind may never
  // flicker to math mid-interpolation.
  const prefixes: string[] = []
  for (let i = start.length; i <= full.length; i++) prefixes.push(full.slice(0, i))
  it.each(prefixes)("prefix stays a note: %s", (text) => expect(lineKind(text)).toBe("note"))

  it.each([
    "thanks for your ${range} seconds.",
    "thanks for your ${range} seconds!",
    "${range} m",
    "- Range: ${unknown} in m",
    "it's ${range} s",
    "${range}",
    "measured ${a} and ${b} here",
    'They said "${range}" seconds',
    "here's the students' ${range} result",
    "the students’ ${range} result",
    "The students' range is ${range} s",
    "The students’ range is ${range} s",
  ])("interpolation prose is a note: %s", (text) => expect(lineKind(text)).toBe("note"))

  it.each([
    "$5 in eur",
    "price = $",
    "$5 + $10 =>",
    "5 + 3 # costs ${range}",
    'x = "total: ${range}"',
    "x = 'total: ${range}'",
    'solve("x = ${y}", "x")',
    "distance in miles",
    "what is 2+2 =>",
    "5 km in miles =>",
  ])("never a note: %s", (text) => expect(lineKind(text)).toBe("math"))
})
