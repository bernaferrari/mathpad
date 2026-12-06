#!/usr/bin/env node
// Renders the README and social-preview images from the HTML in assets/readme/.
//   pnpm readme:images            all images
//   pnpm readme:images hero       only names containing "hero"
// Needs Playwright's Chromium (`pnpm exec playwright install chromium`) and
// network access for Google Fonts (Fraunces, Geist, JetBrains Mono, Noto Sans Math).
import { chromium } from "@playwright/test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, join } from "node:path"
import { statSync } from "node:fs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const dir = join(root, "assets/readme")

const jobs = [
  { page: "hero.html", theme: "light", out: "assets/readme/hero-light.png", width: 1280, height: 720, scale: 2 },
  { page: "hero.html", theme: "dark", out: "assets/readme/hero-dark.png", width: 1280, height: 720, scale: 2 },
  {
    page: "features.html",
    theme: "light",
    out: "assets/readme/features-light.png",
    width: 1280,
    height: 800,
    scale: 2,
  },
  { page: "features.html", theme: "dark", out: "assets/readme/features-dark.png", width: 1280, height: 800, scale: 2 },
  // GitHub: Settings → Social preview. 1280×640, must stay under 1 MB.
  { page: "social.html", theme: "light", out: "assets/readme/social-preview.png", width: 1280, height: 640, scale: 1 },
  // Open Graph / Twitter card for the deployed app (see app/layout.tsx).
  { page: "social.html", theme: "light", out: "public/og.png", width: 1200, height: 630, scale: 1 },
]

const filter = process.argv[2]
const browser = await chromium.launch()
try {
  for (const job of jobs.filter((j) => !filter || j.out.includes(filter))) {
    const context = await browser.newContext({
      viewport: { width: job.width, height: job.height },
      deviceScaleFactor: job.scale,
      colorScheme: job.theme,
    })
    const page = await context.newPage()
    const url = new URL(pathToFileURL(join(dir, job.page)))
    url.searchParams.set("theme", job.theme)
    url.searchParams.set("w", String(job.width))
    url.searchParams.set("h", String(job.height))
    await page.goto(url.href, { waitUntil: "networkidle" })
    await page.waitForSelector("body[data-ready]")
    const out = join(root, job.out)
    await page.locator(".stage").screenshot({ path: out, animations: "disabled" })
    console.log(`${job.out}  ${(statSync(out).size / 1024).toFixed(0)} KB`)
    await context.close()
  }
} finally {
  await browser.close()
}
