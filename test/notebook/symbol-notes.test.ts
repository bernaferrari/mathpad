import { describe, expect, it } from "vitest"
import { MathEngine } from "../../lib/math-engine"
import { symbolNotes } from "../../lib/notebook/symbol-notes"

function notes(source: string) {
  const lines = source.split("\n")
  const { cache } = new MathEngine().process({
    textContent: source,
    descendants(visit) {
      let pos = 0
      for (const line of lines) {
        visit({ type: { name: "paragraph" }, textContent: line }, pos)
        pos += line.length + 2
      }
    },
  })
  return symbolNotes(lines, cache.scopes)
}

describe("symbol descriptions", () => {
  it("reads the comment on a definition line", () => {
    expect(notes("v = 20 m/s // launch speed\nF(x) = x^2 - 3 # the trajectory")).toEqual({
      variables: { v: "launch speed" },
      functions: { f: "the trajectory" },
    })
  })
  it("names a Greek glyph by its spelling", () => {
    expect(notes("θ = 35 deg // launch angle").variables).toEqual({ theta: "launch angle" })
  })
  it("ignores markers in strings and comments on lines that define nothing", () => {
    expect(notes('label = "a // b"\n2 + 2 => // just math\n// a note').variables).toEqual({})
  })
  it("does not retain old comments or read definitions inside diagrams", () => {
    expect(notes("x = 1 // old\nx = 4\n\x60\x60\x60mermaid\nx = 5 // diagram\n\x60\x60\x60").variables).toEqual({})
  })
})
