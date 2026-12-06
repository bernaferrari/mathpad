import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

// The real default: no pinned notebook list.
test.use({ storageState: { cookies: [], origins: [] } })

const mod = process.platform === "darwin" ? "Meta" : "Control"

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

const lines = (page: Page) =>
  page.locator(".np-paper").evaluate((el) => {
    const doc = (
      el as HTMLElement & {
        editor: {
          state: {
            doc: { textBetween: (a: number, b: number, s: string, l: string) => string; content: { size: number } }
          }
        }
      }
    ).editor.state.doc
    return doc.textBetween(0, doc.content.size, "\n", "\n").split("\n")
  })

test("the notebook list floats over the page until pinned", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  const list = page.getByRole("navigation", { name: "Notebooks" })
  await expect(list).toHaveCount(0)

  await page.keyboard.press(`${mod}+Backslash`)
  await expect(list).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(list).toHaveCount(0)

  await page.getByRole("button", { name: "Notebooks" }).click()
  await list.getByRole("button", { name: "Keep notebook list open" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(list).toBeVisible()
  await page.reload()
  await expect(page.getByRole("navigation", { name: "Notebooks" })).toBeVisible()
  await page.getByRole("button", { name: "Hide notebook list" }).click()
  await expect(page.getByRole("navigation", { name: "Notebooks" })).toHaveCount(0)
})

test("the formatting toolbar writes plain-text formatting into text lines only", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await setNotebook(page, "Road trip plan\nWe drive to the coast\nx = 5")
  const toolbar = page.getByRole("toolbar", { name: "Formatting" })

  await page.locator(".np-paper > p").nth(0).click()
  await toolbar.getByRole("button", { name: /Text style/ }).click()
  await page.getByRole("menuitem", { name: "Title" }).click()
  await toolbar.getByRole("button", { name: "Center" }).click()

  await page.locator(".np-paper > p").nth(1).getByText("coast").dblclick()
  await page.keyboard.press(`${mod}+b`)
  await expect(toolbar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true")

  await page.locator(".np-paper > p").nth(2).click()
  await expect(toolbar.getByRole("button", { name: /Bold — for text lines/ })).toHaveAttribute("aria-disabled", "true")
  await page.keyboard.press(`${mod}+b`)

  expect(await lines(page)).toEqual(["# -> Road trip plan <-", "We drive to the **coast**", "x = 5"])
  await expect(page.locator(".np-paper > p").nth(0)).toHaveClass(/np-align-center/)
  await expect(page.locator(".np-paper .np-note-bold")).toHaveText("coast")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Road trip plan")

  // One undo takes back only the bold.
  await page.keyboard.press(`${mod}+z`)
  expect(await lines(page)).toEqual(["# -> Road trip plan <-", "We drive to the coast", "x = 5"])

  const a11y = await new AxeBuilder({ page }).include("[role=toolbar]").analyze()
  expect(a11y.violations).toEqual([])
})
