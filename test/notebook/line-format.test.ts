import { describe, expect, it } from "vitest"
import { inlineSpans, plainText, splitAlignment } from "../../lib/notebook/inline-format"
import { describeLine, setAlign, setBlock, toggleMark } from "../../lib/notebook/line-format"
import { lineKind } from "../../lib/notebook/lines"
import { titleFromText } from "../../lib/notebook/storage"

const marks = (text: string) => inlineSpans(text).map((s) => `${s.mark}:${text.slice(s.open[1], s.close[0])}`)

describe("inline formatting syntax", () => {
  it("finds bold, italic, code and nesting", () => {
    expect(marks("a **b** c")).toEqual(["bold:b"])
    expect(marks("*a* and `c`")).toEqual(["italic:a", "code:c"])
    expect(marks("***both***").sort()).toEqual(["bold:both", "italic:**both**"])
    expect(marks("*a **b** c*").sort()).toEqual(["bold:b", "italic:a **b** c"])
    expect(marks("`**not bold**`")).toEqual(["code:**not bold**"])
  })

  it("never reads multiplication as emphasis", () => {
    expect(marks("2*x*3")).toEqual([])
    expect(marks("a * b * c")).toEqual([])
    expect(marks("x**2")).toEqual([])
  })

  it("parses alignment arrows", () => {
    expect(splitAlignment("-> Hello <-")?.align).toBe("center")
    expect(splitAlignment("-> Hello ->")?.align).toBe("right")
    expect(splitAlignment("Hello <-")).toBeNull()
    expect(splitAlignment("-> <-")).toBeNull()
    const s = splitAlignment("# -> Title <-", 2)!
    expect("# -> Title <-".slice(...s.inner)).toBe("Title")
  })

  it("plain text drops every marker", () => {
    expect(plainText("-> **Road** *trip* <-")).toBe("Road trip")
    expect(plainText("# -> Lab `report` <-", 2)).toBe("# Lab report")
  })
})

describe("line kinds with formatting", () => {
  it.each([
    ["-> Hello world <-", "note"],
    ["-> Final results ->", "note"],
    ["**Bold** words here", "note"],
    ["**Note**", "note"],
    ["*Remember* to convert", "note"],
    ["- **Step** one", "note"],
    ["# -> Title <-", "heading"],
    ["-> x = 5 <-", "math"],
    ["2*x*3", "math"],
    ["x**2", "math"],
    ["a * b * c", "math"],
    ["price * qty =>", "math"],
  ])("%s is %s", (text, kind) => {
    expect(lineKind(text)).toBe(kind)
  })

  it("titles ignore formatting markers", () => {
    expect(titleFromText("# -> **Road** trip <-\nx = 1")).toBe("Road trip")
  })
})

describe("toolbar edits", () => {
  it("bolds the word at the caret and unbolds it again", () => {
    const text = "Remember the units"
    const on = toggleMark(text, "bold", 10, 10)
    expect(on.text).toBe("Remember **the** units")
    expect(describeLine(on.text, on.from, on.to).marks.bold).toBe(true)
    const off = toggleMark(on.text, "bold", on.from, on.to)
    expect(off.text).toBe(text)
  })

  it("snaps partial words and merges nested marks", () => {
    expect(toggleMark("Remember the units", "italic", 2, 5).text).toBe("*Remember* the units")
    expect(toggleMark("a **b** c words", "bold", 0, 9).text).toBe("**a b c** words")
    const both = toggleMark("Some **key** idea", "italic", 7, 10)
    expect(both.text).toBe("Some ***key*** idea")
    expect(describeLine(both.text, 8, 8).marks).toMatchObject({ bold: true, italic: true })
  })

  it("opens an empty pair on a blank line", () => {
    expect(toggleMark("", "bold", 0, 0)).toEqual({ text: "****", from: 2, to: 2 })
  })

  it("leaves math lines alone", () => {
    expect(toggleMark("x = 5", "bold", 0, 5).text).toBe("x = 5")
    expect(setAlign("x = 5", "center", 0, 0).text).toBe("x = 5")
    expect(describeLine("total = a + b =>", 0, 0).canFormat).toBe(false)
  })

  it("aligns text lines after their prefix and keeps the caret on the words", () => {
    const c = setAlign("# Road trip", "center", 4, 4)
    expect(c.text).toBe("# -> Road trip <-")
    expect(c.text.slice(c.from, c.from + 2)).toBe("ad")
    expect(lineKind(c.text)).toBe("heading")
    const r = setAlign(c.text, "right", c.from, c.to)
    expect(r.text).toBe("# -> Road trip ->")
    expect(setAlign(r.text, "left", r.from, r.to).text).toBe("# Road trip")
    expect(describeLine("// -> a note <-", 0, 0).align).toBe("center")
  })

  it("switches block types", () => {
    expect(setBlock("Road trip plan", "title", 0, 0).text).toBe("# Road trip plan")
    expect(setBlock("# Road trip", "heading", 3, 3)).toEqual({ text: "## Road trip", from: 4, to: 4 })
    expect(setBlock("## Road trip", "text", 5, 5).text).toBe("Road trip")
    expect(setBlock("Pack the car", "bullet", 0, 0).text).toBe("- Pack the car")
    expect(setBlock("- Pack the car", "bullet", 4, 4).text).toBe("Pack the car")
    expect(setBlock("x = 5", "note", 0, 0).text).toBe("// x = 5")
    expect(setBlock("x = 5", "bullet", 0, 0).text).toBe("x = 5")
    expect(setBlock("-> Pack the car <-", "bullet", 0, 0).text).toBe("- -> Pack the car <-")
    expect(describeLine("- -> Pack the car <-", 6, 6)).toMatchObject({ block: "bullet", align: "center" })
  })
})

describe("exports keep formatting sensible", () => {
  it("drops arrows in Markdown and maps alignment in LaTeX", async () => {
    const { notebookToMarkdown } = await import("../../lib/notebook/export")
    const { notebookToLatex } = await import("../../lib/notebook/latex")
    const text = "# -> **Road** trip <-\n-> Pack the car ->"
    const outcomes = text.split("\n").map((t, line) => ({ line, kind: lineKind(t) }))
    expect(notebookToMarkdown(text, outcomes)).toBe("# **Road** trip\nPack the car")
    const tex = notebookToLatex("Road trip", text, outcomes)
    expect(tex).toContain("\\begin{center}\n\\section*{Road trip}\n\\end{center}")
    expect(tex).toContain("\\begin{flushright}\nPack the car\n\\end{flushright}")
  })
})
