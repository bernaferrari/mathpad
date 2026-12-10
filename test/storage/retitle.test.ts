import { describe, expect, it } from "vitest"
import { retitleText, titleFromText } from "@/lib/notebook/storage"

describe("retitleText", () => {
  it("rewrites the first heading, keeping its level", () => {
    expect(retitleText("# Old\nx = 1", "New")).toBe("# New\nx = 1")
    expect(retitleText("\n## Old\nx = 1", "New")).toBe("\n## New\nx = 1")
  })
  it("adds a heading when the notebook has none", () => {
    expect(retitleText("x = 1 =>", "Lab 3")).toBe("# Lab 3\nx = 1 =>")
    expect(retitleText("", "Lab 3")).toBe("# Lab 3\n")
  })
  it("the new name is the title the library reads back", () => {
    expect(titleFromText(retitleText("pizzas = 3", "  Pizza   night "))).toBe("Pizza night")
  })
  it("ignores an empty name", () => {
    expect(retitleText("# Keep", "   ")).toBe("# Keep")
  })
})

describe("quiet titles", () => {
  it("a formula or a comment alone never names the notebook", async () => {
    const { titleFromText } = await import("@/lib/notebook/storage")
    expect(titleFromText("price = 14.50/55/2")).toBeNull()
    expect(titleFromText("// just a note")).toBeNull()
    expect(titleFromText("")).toBeNull()
  })
  it("the first heading after math names it, skipping diagram fences", async () => {
    const { titleFromText, firstNotebookHeading } = await import("@/lib/notebook/storage")
    expect(titleFromText("x = 1\n# Later heading")).toBe("Later heading")
    // A # line inside a diagram fence is picture content, not a title.
    const fenced = "```diagram\n# not a heading\n```\n## Real"
    expect(titleFromText(fenced)).toBe("Real")
    expect(firstNotebookHeading(fenced)?.index).toBe(3)
    expect(titleFromText(fenced.replace("## Real", ""))).toBeNull()
  })
  it("retitle edits that same heading in place — level, indent, surroundings", async () => {
    const { retitleText } = await import("@/lib/notebook/storage")
    expect(retitleText("x = 1\n## Old\ny = 2", "New")).toBe("x = 1\n## New\ny = 2")
    expect(retitleText("x = 1\n  # Old\ny = 2", "New")).toBe("x = 1\n  # New\ny = 2")
    // Never inserts a second heading when one exists anywhere.
    expect(retitleText("x = 1\n# Old", "New")).toBe("x = 1\n# New")
  })
  it("long titles are capped at 48 characters with an ellipsis", async () => {
    const { titleFromText } = await import("@/lib/notebook/storage")
    const long = "A".repeat(60)
    const title = titleFromText(`# ${long}`)
    expect(title).toBe(`${"A".repeat(47)}…`)
    expect(title!.length).toBe(48)
  })
})
