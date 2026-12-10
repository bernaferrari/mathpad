import { describe, expect, it } from "vitest"
import { lineClass, typesetLine } from "@/lib/notebook/mathml"

const ctx = { decimal: "." as const, variables: new Set(["a", "b", "c", "x"]), styleSymbols: true }
const SPACE = "<mtext>&#xA0;</mtext>"

describe("operators are spaced like typeset math, not like the keystrokes", () => {
  it("w*h and w * h draw the same", () => {
    const tight = typesetLine("a=b*c", ctx)!.mathml.replace(/ data-np-[a-z]+="[^"]*"/g, "")
    const spaced = typesetLine("a = b * c", ctx)!.mathml.replace(/ data-np-[a-z]+="[^"]*"/g, "")
    expect(tight).toBe(spaced)
    expect(spaced).not.toContain(SPACE)
    expect(spaced).toContain('lspace="0.22em" rspace="0.22em"')
    expect(spaced).toContain('lspace="0.3em" rspace="0.3em"')
  })
})

describe("line height comes from the notation, not from the caret", () => {
  const cls = (line: string) => lineClass(typesetLine(line, ctx)!.mathml)
  it("plain, fraction and tall lines", () => {
    expect(cls("a = b * c")).toBe("np-line-math")
    expect(cls("a = b / c")).toBe("np-line-math np-line-frac")
    expect(cls("a = (b * c)^2 / (2 * x)")).toContain("np-line-tall")
    // A division inside a division is inline now — one bar, one ordinary row.
    expect(cls("a = b / (c / x)")).toBe("np-line-math np-line-frac")
  })
})
