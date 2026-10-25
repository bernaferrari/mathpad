import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"

async function setNotebook(page: Page, text: string) {
  await page.locator(".np-paper").evaluate((el, text) => {
    const editor = (el as HTMLElement & { editor: { commands: { setContent: (doc: unknown) => void } } }).editor
    editor.commands.setContent({ type: "doc", content: text.split("\n").map((line) => ({
      type: "paragraph", ...(line ? { content: [{ type: "text", text: line }] } : {}),
    })) })
  }, text)
}

test("failed autosaves preserve drafts, back up the latest edits, and retry", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    ;(window as any).failSave = true
    Storage.prototype.setItem = function (key, value) {
      if (key === "mathpad.notebooks" && (window as any).failSave) throw new DOMException("Full", "QuotaExceededError")
      return original.call(this, key, value)
    }
  })
  await setNotebook(page, "# Unsaved draft\nx = 42")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Browser storage is full")
  const a11y = await new AxeBuilder({ page }).include("main").analyze()
  expect(a11y.violations).toEqual([])
  await page.screenshot({ path: "test-results/save-recovery.png", fullPage: true })
  await page.getByRole("button", { name: "New notebook", exact: true }).click()
  await expect(page.locator(".np-paper")).toContainText("x = 42")

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Changes not saved/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const file = await (await download).path()
  const backup = JSON.parse(readFileSync(file!, "utf8"))
  expect(backup.notebooks.some((n: { text: string }) => n.text.includes("x = 42"))).toBe(true)
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible()

  await page.evaluate(() => { (window as any).failSave = false })
  await page.getByRole("button", { name: "Retry saving" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0)
  await page.reload()
  await expect(page.locator(".np-paper")).toContainText("x = 42")
})

test("damaged storage stays intact and can be downloaded for recovery", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mathpad.notebooks", "[damaged data")
    localStorage.setItem("mathpad.lastBackup", "damaged timestamp")
  })
  await page.goto("/app")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Your notebooks couldn't be opened")
  expect(await page.evaluate(() => localStorage.getItem("mathpad.notebooks"))).toBe("[damaged data")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download saved data" }).click()
  expect(readFileSync((await (await download).path())!, "utf8")).toBe("[damaged data")

  await page.evaluate(() => localStorage.setItem("mathpad.notebooks", JSON.stringify([
    { id: "recovered", title: "Recovered", text: "# Recovered\nx = 9", updatedAt: new Date().toISOString() },
  ])))
  await page.getByRole("button", { name: "Retry saving" }).click()
  await expect(page.locator(".np-paper")).toContainText("x = 9")
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0)
})

test("blocked storage shows recovery without crashing the app", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.addInitScript(() => {
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key === "mathpad.notebooks") throw new DOMException("Blocked", "SecurityError")
      return original.call(this, key)
    }
  })
  await page.goto("/app")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Browser storage is unavailable")
  expect(errors).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole("button", { name: "Download saved data" })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("editor recalculates hoisted functions and displays comparisons honestly", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await setNotebook(page, "a = f(3)\na =>\nf(x) = x * 2")
  await expect(page.locator(".np-answer-value")).toHaveText("6")
  await setNotebook(page, "a = f(3)\na =>\nf(x) = x * 4")
  await expect(page.locator(".np-answer-value")).toHaveText("12")
  await setNotebook(page, "x = 5\nx == 5 =>\nx == 6 =>")
  await expect(page.locator(".np-answer-value")).toHaveText(["true", "false"])
  await setNotebook(page, "x = 5\nx = missing\nx * 2 =>")
  await expect(page.locator("button.np-answer")).toHaveCount(0)
  await expect(page.locator(".np-answer-error")).toHaveCount(2)
  await expect(page.locator(".np-paper")).toContainText("isn’t defined yet")
})

test("an aborted image transaction reports the failure without inserting a broken image", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore["put"]>) {
      const request = original.apply(this, args)
      const transaction = this.transaction
      request.addEventListener("success", () => transaction.abort())
      return request
    }
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect(page.getByText("Couldn't add the image")).toBeVisible()
  await expect(page.locator(".np-image")).toHaveCount(0)
  expect(errors).toEqual([])
})
