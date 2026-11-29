import { describe, expect, it } from "vitest"
import { configuredSiteUrl, requestOrigin } from "@/lib/site-origin"

describe("configuredSiteUrl", () => {
  it("prefers SITE_URL and falls back to the Vercel production URL", () => {
    expect(configuredSiteUrl({ SITE_URL: "https://math.example.edu" })).toBe("https://math.example.edu")
    expect(configuredSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "mathpad.vercel.app" })).toBe("https://mathpad.vercel.app")
    expect(configuredSiteUrl({ SITE_URL: "https://a.example", VERCEL_PROJECT_PRODUCTION_URL: "b.vercel.app" })).toBe("https://a.example")
    expect(configuredSiteUrl({})).toBeNull()
  })
})

describe("requestOrigin", () => {
  it("builds https origins for real hosts", () => {
    expect(requestOrigin("notebook.example.test", null)).toBe("https://notebook.example.test")
    expect(requestOrigin("notebook.example.test:8443", undefined)).toBe("https://notebook.example.test:8443")
  })
  it("honors an exact x-forwarded-proto", () => {
    expect(requestOrigin("notebook.example.test", "https")).toBe("https://notebook.example.test")
    expect(requestOrigin("notebook.example.test", "http")).toBe("http://notebook.example.test")
  })
  it("accepts an explicit default port and normalizes it away", () => {
    expect(requestOrigin("notebook.example.test:443", "https")).toBe("https://notebook.example.test")
    expect(requestOrigin("notebook.example.test:80", "http")).toBe("http://notebook.example.test")
    // A default port for the *other* scheme is not the default here and stays.
    expect(requestOrigin("notebook.example.test:443", "http")).toBe("http://notebook.example.test:443")
    expect(requestOrigin("notebook.example.test:8080", "https")).toBe("https://notebook.example.test:8080")
  })
  it("ignores junk proto values", () => {
    expect(requestOrigin("example.test", "https,http")).toBe("https://example.test")
    expect(requestOrigin("example.test", "gopher")).toBe("https://example.test")
  })
  it("uses http for loopback when no proto is forwarded", () => {
    expect(requestOrigin("localhost:3100", null)).toBe("http://localhost:3100")
    expect(requestOrigin("127.0.0.1:3100", null)).toBe("http://127.0.0.1:3100")
  })
  it("rejects malformed or injected authorities", () => {
    for (const bad of [
      null, undefined, "", "example.test/evil", "example.test\\evil", "user@example.test", "example.test?x",
      "example.test#x", "a.test,b.test", "exam ple.test", "example.test\t", "user:pass@example.test",
    ]) {
      expect(requestOrigin(bad as string, null)).toBeNull()
    }
  })
  it("never reports a different host than requested", () => {
    expect(requestOrigin("EXAMPLE.TEST", null)).toBe("https://example.test")
  })
})
