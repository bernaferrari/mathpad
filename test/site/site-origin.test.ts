import { describe, expect, it } from "vitest"
import { configuredSiteUrl } from "@/lib/site-origin"

describe("configuredSiteUrl", () => {
  it("prefers SITE_URL and falls back to Vercel's production domain", () => {
    expect(configuredSiteUrl({ SITE_URL: "https://math.example.edu" })).toBe("https://math.example.edu")
    expect(configuredSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "mathpad.vercel.app" })).toBe(
      "https://mathpad.vercel.app",
    )
    expect(configuredSiteUrl({ SITE_URL: "https://a.example", VERCEL_PROJECT_PRODUCTION_URL: "b.vercel.app" })).toBe(
      "https://a.example",
    )
    expect(configuredSiteUrl({})).toBeNull()
  })

  it("rejects malformed, credentialed, or non-HTTP origins", () => {
    expect(configuredSiteUrl({ SITE_URL: "not a url" })).toBeNull()
    expect(configuredSiteUrl({ SITE_URL: "javascript:alert(1)" })).toBeNull()
    expect(configuredSiteUrl({ SITE_URL: "https://user:pass@math.example.edu" })).toBeNull()
  })
})
