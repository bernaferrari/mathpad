import { describe, expect, it } from "vitest"
import { lineClass, typesetLine } from "@/lib/notebook/mathml"

const ctx = { decimal: "." as const, variables: new Set(["a", "b", "c", "x"]), styleSymbols: true }
const SPACE = "<mtext>&#xA0;</mtext>"

describe("a typeset line keeps the spacing that was typed", () => {
  it("each space around an operator is a real space, the operator adds none", () => {
    const ml = typesetLine("a = b * c", ctx)!.mathml
    expect(ml).toContain(`${SPACE}<mo lspace="0" rspace="0" data-np-src="2:3">=</mo>${SPACE}`)
    expect(ml).toContain(`${SPACE}<mo lspace="0" rspace="0" data-np-src="6:7">×</mo>${SPACE}`)
  })
  it("no spaces typed, none drawn", () => {
    const ml = typesetLine("x=b-c", ctx)!.mathml
    expect(ml).not.toContain(SPACE)
  })
  it("outside the editor (no source positions) notation keeps MathML spacing", () => {
    const ml = typesetLine("a = b * c", { ...ctx, styleSymbols: false })!.mathml
    expect(ml).not.toContain(SPACE)
    expect(ml).toContain('lspace="0.3em"')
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
