import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"

async function setText(page: Page, text: string) {
  await page.locator(".np-paper[contenteditable]").evaluate((el, text) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: text
        .split("\n")
        .map((text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) })),
    })
  }, text)
}
async function saved(page: Page) {
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
}

test("switching notebooks isolates undo and pending image insertion", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "# Notebook A\nvalue = 1")
  await saved(page)
  await page.evaluate(() => {
    const original = window.createImageBitmap
    ;(window as any).createImageBitmap = async (...args: unknown[]) => {
      await new Promise<void>((resolve) => {
        ;(window as any).finishPhoto = resolve
      })
      return (original as any)(...args)
    }
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishPhoto)).toBe("function")
  await page.getByRole("button", { name: "New notebook", exact: true }).click()
  await setText(page, "# Notebook B\nvalue = 2")
  await saved(page)
  await page.getByRole("navigation", { name: "Notebooks" }).getByText("Notebook A", { exact: true }).click()
  await page.locator(".np-paper[contenteditable]").focus()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("value = 1")
  await page.evaluate(() => (window as any).finishPhoto())
  await page.waitForTimeout(150)
  await expect(page.locator(".np-image")).toHaveCount(0)
  await page.getByRole("navigation", { name: "Notebooks" }).getByText("Notebook B", { exact: true }).click()
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("value = 2")
})

test("concurrent tabs preserve both versions and empty notebooks", async ({ page, context }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  const other = await context.newPage()
  await other.goto("/app")
  await expect(other.locator(".np-paper[contenteditable]")).toBeVisible()
  await expect(
    other.getByRole("navigation", { name: "Notebooks" }).getByText("Untitled notebook", { exact: true }),
  ).toHaveCount(1)
  await Promise.all([setText(page, "# Tab one\n1 + 1 =>"), setText(other, "# Tab two\n2 + 2 =>")])
  await saved(page)
  await saved(other)
  await expect(page.getByRole("navigation", { name: "Notebooks" })).toContainText("Tab one")
  await expect(page.getByRole("navigation", { name: "Notebooks" })).toContainText("Tab two")
  await other.close()
})

test("malformed shared images remain editable across reloads and missing photos do not block backups", async ({
  page,
}) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "# Shared pictures\n![a](https://[)\n![lost](local:unavailable)\n2+2 =>")
  await expect(page.locator("button.np-answer")).toContainText("4")
  await saved(page)
  await page.reload()
  await expect(page.locator("button.np-answer")).toContainText("4")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const backup = JSON.parse(readFileSync((await (await download).path())!, "utf8"))
  expect(backup.notebooks.some((n: { text: string }) => n.text.includes("2+2"))).toBe(true)
  expect(backup.missingImages).toEqual(["unavailable"])
  expect(errors).toEqual([])
})

test("answer buttons work with Enter and Space without changing notebook text", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "6 * 7 =>")
  const answer = page.getByRole("button", { name: /Answer 42/ })
  await expect(answer).toBeVisible()
  await answer.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".np-work")).toBeVisible()
  await expect(answer).toBeFocused()
  await page.keyboard.press("Space")
  await expect(page.locator(".np-work")).toHaveCount(0)
  await expect(answer).toBeFocused()
  expect(await page.locator(".np-paper[contenteditable]").evaluate((el) => (el as any).editor.getText())).toBe(
    "6 * 7 =>",
  )
})

test("runaway calculations cannot block typing and recover on the next edit", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "zeros(1e5, 1e5) =>")
  await expect(page.locator(".np-answer-error")).toContainText("Matrix too large")
  await setText(page, "f(x) = if(x < 1, 1, f(x-1)+f(x-1))\nf(100) =>")
  await page.locator(".np-paper[contenteditable]").evaluate((el) => (el as any).editor.commands.focus("end"))
  await expect(page.locator(".np-paper[contenteditable]")).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.type("6*7 =>")
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("6*7 =>")
  await setText(page, "6*7 =>")
  await expect(page.locator(".np-answer-value")).toHaveText("42")
})

test("theme returns to system and the landing editor loads on demand", async ({ page }) => {
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  await expect(demo).toBeVisible()
  await expect(demo.locator(".np-answer:visible").first()).toBeVisible()
  await page.screenshot({ path: "test-results/audit-landing.png", fullPage: false })
  await page.goto("/app#template=welcome")
  const total = page.getByRole("button", { name: /^Answer 50\.00 USD/ })
  await expect(total).toBeVisible()
  const toggle = page.getByRole("button", { name: /^Switch to (dark|light) mode$/ })
  await expect(toggle).toHaveAccessibleName("Switch to dark mode")
  await toggle.click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await expect(toggle).toHaveAccessibleName("Switch to light mode")
  await total.click()
  await expect(page.locator(".np-work")).toBeVisible()
  await page.waitForTimeout(220) // Inspect the settled panel, after its entrance transition.
  await page.screenshot({ path: "test-results/audit-dark-work.png", fullPage: false })
  const gap = await page.locator(".np-paper > p", { hasText: "total = price" }).evaluate((el) => {
    const work = el.querySelector(".np-work")!
    return el.getBoundingClientRect().bottom - work.getBoundingClientRect().bottom
  })
  expect(gap).toBeLessThan(20)
  await toggle.click()
  await expect(page.locator("html")).not.toHaveClass(/dark/)
  await expect(toggle).toHaveAccessibleName("Switch to dark mode")
})

test("exports wait for the current calculation and decimal changes preserve values", async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.Worker
    ;(window as any).Worker = class extends Original {
      set onmessage(listener: ((event: MessageEvent) => void) | null) {
        super.onmessage = (event) => {
          if ((window as any).holdMath) (window as any).releaseMath = () => listener?.call(this, event)
          else listener?.call(this, event)
        }
      }
    }
  })
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "6 * 7 =>")
  await expect(page.locator("button.np-answer")).toContainText("42")
  await page.evaluate(() => {
    ;(window as any).holdMath = true
  })
  await setText(page, "6 * 8 =>")
  await expect.poll(() => page.evaluate(() => typeof (window as any).releaseMath)).toBe("function")
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  let downloaded = false
  page.once("download", () => {
    downloaded = true
  })
  await page.getByRole("menuitem", { name: "Download as text", exact: true }).click()
  await page.waitForTimeout(100)
  expect(downloaded).toBe(false)
  const download = page.waitForEvent("download")
  await page.evaluate(() => {
    ;(window as any).holdMath = false
    ;(window as any).releaseMath()
  })
  expect(readFileSync((await (await download).path())!, "utf8")).toBe("6 * 8 => 48")
  await setText(page, "[1,2] =>")
  await expect(page.locator(".np-answer-value")).toHaveText("[1, 2]")
  await page.getByRole("button", { name: /decimal mark/ }).click()
  await page.getByRole("menuitemradio", { name: /Comma/ }).click()
  await expect(page.locator(".np-answer-value")).toHaveText("[1; 2]")
})

test("a backup contains the latest draft when it causes the first failed save", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "# Existing\nx = 1")
  await saved(page)
  await page.evaluate(() => {
    const timeout = window.setTimeout
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) =>
      timeout(fn, delay === 400 ? 60_000 : delay, ...args)) as typeof setTimeout
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("mathpad.notebooks")) throw new DOMException("Full", "QuotaExceededError")
      return write.call(this, key, value)
    }
  })
  await setText(page, "# Latest\nx = 99")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Not backed up yet/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const backup = JSON.parse(readFileSync((await (await download).path())!, "utf8"))
  expect(backup.notebooks.some((n: { text: string }) => n.text === "# Latest\nx = 99")).toBe(true)
})

test("a simultaneous sibling save follows this editor's own revision into its conflict copy", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await setText(page, "# My version\nvalue = 1")
  await saved(page)
  await page.evaluate(() => {
    const id = localStorage.getItem("mathpad.active")!
    const key = Object.keys(localStorage).find(
      (key) => key.includes(".revision:v2:") && JSON.parse(localStorage.getItem(key)!).id === id,
    )!
    const own = JSON.parse(localStorage.getItem(key)!)
    const sibling = {
      ...own,
      revision: "z-simultaneous-sibling",
      notebook: { ...own.notebook, text: "# Other version\nvalue = 2" },
    }
    const siblingKey = "mathpad.notebooks.revision:v2:" + sibling.revision
    localStorage.setItem(siblingKey, JSON.stringify(sibling))
    localStorage.setItem("mathpad.notebooks.head:" + id, sibling.revision)
    window.dispatchEvent(new StorageEvent("storage", { key: siblingKey }))
  })
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("value = 1")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My version")
  await page.getByRole("navigation", { name: "Notebooks" }).getByText("Other version", { exact: true }).click()
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("value = 2")
})
