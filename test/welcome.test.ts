import { describe, expect, it } from "vitest"
import { WELCOME_HTML, WELCOME_TITLE } from "../lib/documents/welcome"

describe("welcome document", () => {
  it("has three beats with =>", () => {
    expect(WELCOME_TITLE.length).toBeGreaterThan(0)
    const arrows = (WELCOME_HTML.match(/=>/g) || []).length
    expect(arrows).toBeGreaterThanOrEqual(3)
  })
})
