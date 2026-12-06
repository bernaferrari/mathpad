import { defineConfig, devices } from "@playwright/test"

const PORT = 3100

/** Real browsers against a production build: `pnpm e2e`. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  // Mobile Safari starts a fresh browser context and loads the editor and worker.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chrome",
      use: {
        ...devices["Desktop Chrome"],
        permissions: ["clipboard-read", "clipboard-write"],
        // Most flows click the notebook list directly, so it starts pinned
        // beside the page; nav-format.spec.ts covers the floating default.
        storageState: {
          cookies: [],
          origins: [
            {
              origin: `http://localhost:${PORT}`,
              localStorage: [{ name: "mathpad:notebook-list-pinned", value: "1" }],
            },
          ],
        },
      },
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: "android-chrome",
      use: { ...devices["Pixel 7"] },
      testMatch: /(?:mobile|graph-accessibility|selection-layout)\.spec\.ts/,
    },
    {
      name: "iphone-safari",
      use: { ...devices["iPhone 15"] },
      testMatch: /(?:mobile|graph-accessibility|selection-layout)\.spec\.ts/,
    },
  ],
  webServer: {
    command: `NEXT_DIST_DIR=.next-e2e pnpm exec next build && NEXT_DIST_DIR=.next-e2e pnpm exec next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    // This includes the production build and static page generation on a cold machine.
    timeout: 300_000,
    reuseExistingServer: false,
  },
})
