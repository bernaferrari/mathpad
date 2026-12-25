import { test, expect } from "@playwright/test"

test("discover agent resources and approve each live operation", async ({ page }) => {
  await page.goto("/agents")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("MathPad")
  for (const link of await page.locator("li a").all()) {
    const response = await page.request.get((await link.getAttribute("href"))!)
    expect(response.ok()).toBe(true)
    expect((await response.text()).length).toBeGreaterThan(100)
  }
  await page.addInitScript(() => {
    const registry = new Map()
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        async registerTool(tool: any, { signal }: any) {
          registry.set(tool.name, tool)
          signal.addEventListener("abort", () => registry.delete(tool.name))
        },
      },
    })
    Object.assign(window, { registry })
  })
  await page.goto("/app#new")
  await page.waitForFunction(() => (window as any).registry.has("insert_mathpad"))
  const call = (name: string, accept: boolean) => {
    page.once("dialog", async (dialog) => {
      if (accept) await dialog.accept()
      else await dialog.dismiss()
    })
    return page.evaluate((name) => (window as any).registry.get(name).execute({ source: "6 * 7 =>" }), name)
  }
  expect(await call("read_mathpad", false)).toHaveProperty("error")
  expect(await call("insert_mathpad", false)).toHaveProperty("error")
  expect(await call("insert_mathpad", true)).toEqual({ inserted: true })
  await expect(page.getByRole("button", { name: /^Answer 42/ })).toBeVisible()
  expect((await call("read_mathpad", true)).source).toContain("6 * 7 =>")
})

test("an agent link opens with the verified answer in the real editor", async ({ page, baseURL }) => {
  const { execFileSync } = await import("node:child_process")
  const output = execFileSync(
    process.execPath,
    ["--import", "tsx", "lib/agents/cli.ts", "share", "-", "--json", "--origin", baseURL!],
    { input: "# Trip\ndistance = 420 km\ndistance / 6 hr =>", encoding: "utf8" },
  )
  const { answers, url } = JSON.parse(output)
  await page.goto(url)
  await expect(page.locator(".np-answer-value")).toHaveText(answers[0].display)
  await expect(page).toHaveURL(/\/app$/)
})
