import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"

async function setNotebook(page: Page, text: string) {
  await page.locator(".np-paper").evaluate((el, text) => {
    const editor = (el as HTMLElement & { editor: { commands: { setContent: (doc: unknown) => void } } }).editor
    editor.commands.setContent({
      type: "doc",
      content: text.split("\n").map((line) => ({
        type: "paragraph",
        ...(line ? { content: [{ type: "text", text: line }] } : {}),
      })),
    })
  }, text)
}

test("failed autosaves preserve drafts, back up the latest edits, and retry", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    ;(window as any).failSave = true
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("mathpad.notebooks") && (window as any).failSave)
        throw new DOMException("Full", "QuotaExceededError")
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

  await page.evaluate(() => {
    ;(window as any).failSave = false
  })
  await page.getByRole("button", { name: "Retry saving" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0)
  await page.reload()
  await expect(page.locator(".np-paper")).toContainText("x = 42")
})

test("a failed rename keeps the new title in the draft, the backup, and the retry", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await setNotebook(page, "# Old name\nx = 1")
  await expect(page.locator("main > header h1")).toContainText("Old name")
  // Wait for the initial save to finish before forcing quota failures.
  await expect(page.locator("main > header").getByText("Saved in this browser")).toBeVisible()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    ;(window as any).failSave = true
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("mathpad.notebooks") && (window as any).failSave)
        throw new DOMException("Full", "QuotaExceededError")
      return original.call(this, key, value)
    }
  })
  // The draft already failed to save before the rename starts — the rename
  // must build on that pending text, not on the stale durable copy.
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate((el) => {
    const ed = (el as any).editor
    ed.commands.insertContentAt(ed.state.doc.content.size, {
      type: "paragraph",
      content: [{ type: "text", text: "y = 2" }],
    })
  })
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Browser storage is full")

  await page.locator("main > header h1 button").click()
  const rename = page.getByRole("textbox", { name: "Notebook name" })
  await rename.fill("Renamed experiment")
  await rename.press("Enter")
  // The rename rides the autosave on top of the failed draft: the editor text
  // carries the renamed heading and the unsaved body, so later edits build on it.
  await expect(page.locator(".np-paper")).toContainText("# Renamed experiment")
  await expect(page.locator(".np-paper")).toContainText("y = 2")

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Changes not saved/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const file = await (await download).path()
  const backup = JSON.parse(readFileSync(file!, "utf8"))
  expect(
    backup.notebooks.some((n: { text: string }) => n.text.includes("# Renamed experiment") && n.text.includes("y = 2")),
  ).toBe(true)

  await page.evaluate(() => {
    ;(window as any).failSave = false
  })
  await page.getByRole("button", { name: "Retry saving" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0)
  await page.reload()
  await expect(page.locator("main > header h1")).toContainText("Renamed experiment")
  await expect(page.locator(".np-paper")).toContainText("# Renamed experiment")
  await expect(page.locator(".np-paper")).toContainText("y = 2")
})

test("damaged storage stays intact and can be downloaded for recovery", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mathpad.notebooks.revision:v2:damaged", "[damaged data")
    localStorage.setItem("mathpad.lastBackup", "damaged timestamp")
  })
  await page.goto("/app")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Your notebooks couldn't be opened")
  expect(await page.evaluate(() => localStorage.getItem("mathpad.notebooks.revision:v2:damaged"))).toBe("[damaged data")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download saved data" }).click()
  expect(
    JSON.parse(readFileSync((await (await download).path())!, "utf8")).revisions[
      "mathpad.notebooks.revision:v2:damaged"
    ],
  ).toBe("[damaged data")

  await page.evaluate(() =>
    localStorage.setItem(
      "mathpad.notebooks.revision:v2:damaged",
      JSON.stringify({
        version: 2,
        id: "recovered",
        revision: "damaged",
        parent: null,
        notebook: {
          id: "recovered",
          title: "Recovered",
          text: "# Recovered\nx = 9",
          decimal: ".",
          updatedAt: new Date().toISOString(),
        },
      }),
    ),
  )
  await page.getByRole("button", { name: "Retry saving" }).click()
  await expect(page.locator(".np-paper")).toContainText("x = 9")
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0)
})

test("blocked storage shows recovery without crashing the app", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, "length", {
      get() {
        throw new DOMException("Blocked", "SecurityError")
      },
    })
  })
  await page.goto("/app")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Browser storage is unavailable")
  expect(errors).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole("button", { name: "Download saved data" })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("editor recalculates functions in order and displays comparisons honestly", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await setNotebook(page, "f(x) = x * 2\na = f(3)\na =>")
  await expect(page.locator(".np-answer-value")).toHaveText("6")
  await setNotebook(page, "f(x) = x * 4\na = f(3)\na =>")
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
    const original = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore["add"]>) {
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

test("a focused editor receives external saves and does not replay an old save after switching", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await paper.click()
  await page.keyboard.type("# Original")
  await page.waitForTimeout(600)
  const other = await page.context().newPage()
  await other.goto("/app")
  await expect(other.locator(".np-paper")).toBeVisible()
  await setNotebook(other, "# External save")
  await expect(other.getByText("Saving…", { exact: true })).toHaveCount(0)
  await expect(paper).toContainText("External save")
  await paper.evaluate((el) => (el as any).editor.commands.focus("end"))
  await expect(paper).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.type("local = 9")
  await page.waitForTimeout(600)
  await page.getByRole("button", { name: "New notebook", exact: true }).click()
  await page.getByRole("navigation", { name: "Notebooks" }).getByText("External save", { exact: true }).click()
  await expect(paper).toContainText("local = 9")
  await other.close()
})

test("text literals and comments do not get draggable numbers or Greek decorations", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await paper.click()
  await page.keyboard.type('"theta 123 => 456" =>')
  await page.keyboard.press("Enter")
  await page.keyboard.type("2 + 3 // theta 789")
  await page.keyboard.press("Escape")
  await expect(paper.locator(".np-num")).toHaveCount(2)
  await expect(paper.locator(".np-greek")).toHaveCount(0)
  await expect(paper.locator(".np-answer-value")).toHaveText("theta 123 => 456")
})
