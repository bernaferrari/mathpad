import { expect, test, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  await paper.click()
  return paper
}

test("a formula never becomes the header, sidebar, or tab title", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("price = 14.50/55/2")
  // Untitled sentinel — never the formula echoing back at the reader.
  await expect(page.locator("main > header h1")).toHaveText("Untitled notebook")
  await expect(page).toHaveTitle(/Untitled notebook/)
  await page.waitForTimeout(600) // autosave settle
  await page.reload()
  await expect(page.locator("main > header h1")).toHaveText("Untitled notebook")
})

test("a later heading names the notebook and survives reload", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("x = 1")
  await page.keyboard.press("Enter")
  await page.keyboard.type("# Lab notes")
  await expect(page.locator("main > header h1")).toHaveText("Lab notes")
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.locator("main > header h1")).toHaveText("Lab notes")
  await expect(page).toHaveTitle(/Lab notes/)
})

test("deleting the heading falls back instead of reviving a stale name", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("# Temp name")
  await expect(page.locator("main > header h1")).toHaveText("Temp name")
  await page.waitForTimeout(600)
  // Remove the whole heading line.
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await page.keyboard.press("Backspace")
  await expect(page.locator("main > header h1")).toHaveText("Untitled notebook")
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.locator("main > header h1")).toHaveText("Untitled notebook")
})
