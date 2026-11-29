import { expect, test, request as playwrightRequest } from "@playwright/test"

const BASE = "http://localhost:3100"

// Unconfigured self-hosted builds derive the social origin per request from
// the Host header; configured deployments (SITE_URL / Vercel production URL)
// publish the canonical configured origin no matter what host is asked. Which
// behavior is live depends on the build environment, so the test branches on
// the same variables instead of skipping either path.
const configured =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null)

test("social preview images use the correct origin and are retrievable", async () => {
  const ctx = await playwrightRequest.newContext({
    extraHTTPHeaders: {
      host: "notebook.example.test",
      "x-forwarded-proto": "https",
      "user-agent": "Twitterbot/1.0",
    },
  })
  const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const expectedOrigin = configured ?? "https://notebook.example.test"
  for (const path of ["/", "/app"]) {
    const response = await ctx.get(`${BASE}${path}`)
    expect(response.ok()).toBe(true)
    const html = await response.text()
    for (const pattern of [/<meta property="og:image" content="([^"]+)"/, /<meta name="twitter:image" content="([^"]+)"/]) {
      const match = html.match(pattern)
      expect(match, `${path} should carry ${pattern}`).toBeTruthy()
      expect(match![1]).toMatch(new RegExp(`^${escapeRe(expectedOrigin)}/`))
      // The image itself is actually served at that path.
      const local = await ctx.get(`${BASE}${new URL(match![1]).pathname}`)
      expect(local.ok()).toBe(true)
      expect(local.headers()["content-type"]).toContain("image/png")
    }
  }
  // A different host never receives the previous host's cached tags. With a
  // canonical configuration both hosts publish the configured origin; without
  // one each publishes its own.
  const other = await playwrightRequest.newContext({
    extraHTTPHeaders: { host: "other.example.test", "x-forwarded-proto": "https", "user-agent": "Twitterbot/1.0" },
  })
  const html = await (await other.get(`${BASE}/`)).text()
  const match = html.match(/<meta property="og:image" content="([^"]+)"/)
  const otherOrigin = configured ?? "https://other.example.test"
  expect(match![1]).toMatch(new RegExp(`^${escapeRe(otherOrigin)}/`))
  await ctx.dispose()
  await other.dispose()
})
