import { expect, test, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
const card = (page: Page) => page.locator(".np-selection-graph")

test("selecting an expression shows its graph; Esc and typing put it away", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("f(x) = x^2 - 4")
  await page.keyboard.press("Escape")
  await page.keyboard.press("End")
  await page.keyboard.press("Shift+Home")

  await expect(card(page)).toBeVisible()
  await expect(card(page)).toContainText("f as x changes")
  await expect(card(page).locator("path.np-sg-curve")).toHaveAttribute("d", /^M/)

  await page.keyboard.press("Escape")
  await expect(card(page)).toHaveCount(0)

  await page.keyboard.press("End")
  await page.keyboard.press("Shift+Home")
  await expect(card(page)).toBeVisible()
  await page.keyboard.press("ArrowRight")
  await expect(card(page)).toHaveCount(0)
})

test("a notebook value becomes the input, with its current point and units", async ({ page }) => {
  await blankNotebook(page)
  for (const line of ["L = 4 m", "g = 9.81 m/s^2", "T = 2pi sqrt(L/g) =>"]) {
    await page.keyboard.type(line)
    await page.keyboard.press("Escape")
    await page.keyboard.press("Enter")
  }
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("End")
  await page.keyboard.press("Shift+Home")

  await expect(card(page)).toContainText("T as")
  await expect(card(page)).toContainText(/Now L = 4 m → 4\.01 s/)
  await expect(card(page).locator("circle.np-sg-now")).toBeVisible()

  await card(page).getByRole("radio", { name: "Vary g" }).click()
  await expect(card(page)).toContainText(/Now g = 9\.81 m\/s² → 4\.01 s/)
  // Picking the input keeps the selection (and the card) in place.
  await expect(card(page)).toBeVisible()
})

test("half a name or two unknowns draw nothing", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("y = a + b")
  await page.keyboard.press("Escape")
  await page.keyboard.press("End")
  await page.keyboard.press("Shift+Home")
  await page.waitForTimeout(700)
  await expect(card(page)).toHaveCount(0)
})
