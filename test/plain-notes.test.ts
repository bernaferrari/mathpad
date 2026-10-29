import {describe, expect, it} from "vitest"
import {lineKind} from "../lib/notebook/lines"
import {MathEngine} from "../lib/math-engine"

describe("plain-language notebook lines", () => {
  it.each(["My notes", "The answer should be = 42", "Anotações da aula", "Resumo da prova = 42", "Some notes.", "// 2 + 2 = 5"]) (
    "recognizes a note: %s", text => expect(lineKind(text)).toBe("note"),
  )
  it.each([
    "total   = 42", "x + y = 2", "f(x) = x^2", 'message = "The answer = 42"',
    "what is 2+2 =>", "area of circle radius 10 =>", "5 km in miles =>",
    "distance in miles", "pi rad", "Some words =>", "Some notes + 4",
  ])("preserves a calculation: %s", text => expect(lineKind(text)).toBe("math"))

  it("skips notes without changing assignments or natural-language results", () => {
    const lines = ["The answer should be = 42", "total   = 42", 'message = "The answer = 42"',
      "what is 2+2 =>", "total =>", "5 km in miles =>"]
    const doc = {descendants(fn: (node: any, pos: number) => void) {
      lines.forEach((text, i) => fn({type: {name: "paragraph"}, textContent: text}, i))
    }}
    const result = new MathEngine().process(doc as any).doc
    expect(result.errors.size).toBe(0)
    expect(result.variables.total).toBe(42)
    expect(result.variables.message).toBe("The answer = 42")
    expect(result.results.get(3)?.value).toBe(4)
    expect(result.results.get(4)?.value).toBe(42)
    expect(result.results.get(5)?.type).not.toBe("error")
  })
})
