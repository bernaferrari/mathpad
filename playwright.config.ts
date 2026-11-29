import { defineConfig, devices } from "@playwright/test"

const PORT = 3100

/** Real browsers against a production build: `pnpm e2e`. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chrome",
      use: { ...devices["Desktop Chrome"], permissions: ["clipboard-read", "clipboard-write"] },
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
    command: `NEXT_DIST_DIR=.next-e2e npx next build && NEXT_DIST_DIR=.next-e2e npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000,
    reuseExistingServer: false,
  },
})
