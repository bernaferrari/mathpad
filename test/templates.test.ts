import { describe, expect, it } from "vitest"
import { KILLER_TEMPLATES } from "../lib/documents/templates"

describe("killer templates", () => {
  it("has three award templates with live results", () => {
    expect(KILLER_TEMPLATES.length).toBeGreaterThanOrEqual(3)
    for (const t of KILLER_TEMPLATES) {
      expect((t.html.match(/=>/g) || []).length).toBeGreaterThanOrEqual(2)
      expect(t.html.includes("<strong>")).toBe(true)
    }
  })
})
