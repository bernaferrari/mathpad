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
