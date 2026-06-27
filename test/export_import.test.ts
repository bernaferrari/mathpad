import { describe, expect, it } from "vitest"
import {
  buildMathPadFile,
  parseMathPadFile,
  textToHtml,
} from "../lib/documents/export-import"

describe("export-import", () => {
  it("round-trips mathpad json", () => {
    const file = buildMathPadFile({
      title: "Demo",
      contentHtml: "<p>x = 1 =></p>",
      contentText: "x = 1 =>",
      engine: "native",
    })
    const raw = JSON.stringify(file)
    const parsed = parseMathPadFile(raw)
    expect(parsed?.title).toBe("Demo")
    expect(parsed?.contentHtml).toContain("x = 1")
    expect(parsed?.engine).toBe("native")
  })

  it("textToHtml wraps lines", () => {
    expect(textToHtml("a\nb")).toContain("<p>a</p>")
    expect(textToHtml("a\nb")).toContain("<p>b</p>")
  })

  it("rejects non-mathpad json", () => {
    expect(parseMathPadFile('{"foo":1}')).toBeNull()
  })
})
