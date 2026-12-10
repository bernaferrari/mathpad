import { describe, expect, it } from "vitest"
import { scrubbedNumber } from "@/lib/notebook/scrub"

const plain = { altKey: false, shiftKey: false }

describe("scrubbedNumber", () => {
  it("retains small decimal and scientific scales", () => {
    expect(scrubbedNumber("1e-6", 6, plain, ".")).toBe("2e-6")
    expect(scrubbedNumber("0.00000049", 6, plain, ".")).toBe("0.00000050")
  })
  it("steps whole numbers by one per 6 pixels", () => {
    expect(scrubbedNumber("7", 18, plain, ".")).toBe("10")
    expect(scrubbedNumber("7", -18, plain, ".")).toBe("4")
    expect(scrubbedNumber("7", 3, plain, ".")).toBe("8") // rounds half up per 6px step
    expect(scrubbedNumber("7", 2, plain, ".")).toBe("7")
  })
  it("scrubs grouped literals from their complete spelling", () => {
    expect(scrubbedNumber("1_000", 6, plain, ".")).toBe("1001")
    expect(scrubbedNumber("1_000", -6, plain, ".")).toBe("999")
  })
  it("returning to the origin preserves the exact typed spelling", () => {
    expect(scrubbedNumber("1_000", 0, plain, ".")).toBe("1_000")
    expect(scrubbedNumber("1_000", 2, plain, ".")).toBe("1_000") // sub-step motion rounds to zero steps
    expect(scrubbedNumber("7", 2, plain, ".")).toBe("7")
  })

  it("keeps huge integers exact through BigInt math", () => {
    expect(scrubbedNumber("9007199254740993", 6, plain, ".")).toBe("9007199254740994")
    expect(scrubbedNumber("123456789012345678901234567890", -6, plain, ".")).toBe("123456789012345678901234567889")
  })
  it("clamps at zero", () => {
    expect(scrubbedNumber("3", -60, plain, ".")).toBe("0")
    expect(scrubbedNumber("1.5", -600, plain, ".")).toBe("0.0")
  })
  it("steps decimals by their typed precision", () => {
    expect(scrubbedNumber("12.50", 6, plain, ".")).toBe("12.51")
    expect(scrubbedNumber("0.25", -6, plain, ".")).toBe("0.24")
  })
  it("shift steps ten times faster, alt ten times finer", () => {
    expect(scrubbedNumber("7", 6, { altKey: false, shiftKey: true }, ".")).toBe("17")
    expect(scrubbedNumber("7", 6, { altKey: true, shiftKey: false }, ".")).toBe("7.1")
    expect(scrubbedNumber("7", -6, { altKey: true, shiftKey: false }, ".")).toBe("6.9")
    expect(scrubbedNumber("12.5", 6, { altKey: true, shiftKey: false }, ".")).toBe("12.51")
  })
  it("alt shift compose", () => {
    expect(scrubbedNumber("7", 6, { altKey: true, shiftKey: true }, ".")).toBe("8.0")
  })
  it("writes the decimal mark the number itself uses", () => {
    expect(scrubbedNumber("12,50", 6, plain, ",")).toBe("12,51")
    expect(scrubbedNumber("7", 6, plain, ",")).toBe("8")
    expect(scrubbedNumber("7", 6, { altKey: true, shiftKey: false }, ",")).toBe("7,1")
  })
  it("leaves non-numbers alone", () => {
    expect(scrubbedNumber("abc", 60, plain, ".")).toBe("abc")
  })
})
