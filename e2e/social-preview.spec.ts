import { expect, test, request as playwrightRequest } from "@playwright/test"

const BASE = "http://localhost:3100"

// Configured deployments (SITE_URL / Vercel production URL) publish the
// canonical configured origin in og:image and twitter:image no matter what
// Host header is sent. Unconfigured builds stay statically prerendered and
// omit absolute OG image URLs rather than trusting an arbitrary Host header.
const configured =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null)

test("social preview metadata never reflects untrusted Host headers and /og.png is served", async () => {
  const ctx = await playwrightRequest.newContext({
    extraHTTPHeaders: {
      host: "notebook.example.test",
      "x-forwarded-proto": "https",
      "user-agent": "Twitterbot/1.0",
    },
  })
  const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  for (const path of ["/", "/app"]) {
    const response = await ctx.get(`${BASE}${path}`)
    expect(response.ok()).toBe(true)
    const html = await response.text()
    for (const pattern of [
      /<meta property="og:image" content="([^"]+)"/,
      /<meta name="twitter:image" content="([^"]+)"/,
    ]) {
      const match = html.match(pattern)
      if (configured) {
        expect(match, `${path} should carry ${pattern}`).toBeTruthy()
        expect(match![1]).toMatch(new RegExp(`^${escapeRe(configured)}/`))
      } else {
        expect(match).toBeNull()
        expect(html).not.toContain("notebook.example.test")
      }
    }
  }
  const ogImage = await ctx.get(`${BASE}/og.png`)
  expect(ogImage.ok()).toBe(true)
  expect(ogImage.headers()["content-type"]).toContain("image/png")
  await ctx.dispose()
})
