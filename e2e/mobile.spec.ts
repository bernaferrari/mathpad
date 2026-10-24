import { expect, test } from "@playwright/test"

test.describe("on a phone", () => {
  test("the math key row inserts symbols at the caret", async ({ page }) => {
    await page.goto("/app#new")
    const paper = page.locator(".np-paper")
    await paper.tap()
    await page.keyboard.type("6")
    await page.getByRole("button", { name: "Times" }).tap()
    await page.keyboard.type("7")
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-paper > p").first()).toContainText("6 * 7 =>")
    await expect(page.locator(".np-answer-value")).toHaveText("42")
  })

  test("√ key inserts sqrt() with the caret inside", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.getByRole("button", { name: "Square root" }).tap()
    await page.keyboard.type("49")
    await page.getByRole("button", { name: "Close bracket" }).tap()
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-paper > p").first()).toContainText("sqrt(49) =>")
    await expect(page.locator(".np-answer-value")).toHaveText("7")
  })

  test("the side panel opens as a sheet", async ({ page }) => {
    await page.goto("/app")
    await page.getByRole("button", { name: /Values, graph/ }).tap()
    await expect(page.getByRole("tab", { name: "Graph" })).toBeVisible()
  })

  test("landing page fits the screen", async ({ page }) => {
    await page.goto("/")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})
