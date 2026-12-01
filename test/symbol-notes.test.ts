import { describe, expect, it } from "vitest"
import { symbolNotes } from "../lib/notebook/symbol-notes"

describe("symbol descriptions", () => {
  it("reads the comment on a definition line", () => {
    expect(symbolNotes("v = 20 m/s // launch speed\nf(x) = x^2 - 3 # the trajectory")).toEqual({
      v: "launch speed",
      f: "the trajectory",
    })
  })
  it("names a Greek glyph by its spelling", () => {
    expect(symbolNotes("θ = 35 deg // launch angle")).toEqual({ theta: "launch angle" })
  })
  it("ignores comment markers inside quoted text and lines that define nothing", () => {
    expect(symbolNotes('label = "a // b"\n2 + 2 => // just math\n// a note')).toEqual({})
  })
})
