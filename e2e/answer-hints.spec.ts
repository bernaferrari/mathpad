import { expect, test } from "@playwright/test"

// Other specs pin the notebook list; here it floats, as for a new visitor.
test.use({ storageState: { cookies: [], origins: [] } })

test("a calculation without an arrow offers its answer", async ({ page }) => {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
  await page.keyboard.type("2 + 2")
  const offer = page.locator(".np-ask")
  await expect(offer).toBeVisible()
  await expect(page.locator(".np-answer")).toHaveCount(0)
  await offer.click()
  await expect(page.locator(".np-answer-value")).toHaveText("4")
  await expect(offer).toHaveCount(0)
  // One undo takes the arrow back out.
  await page.keyboard.press("ControlOrMeta+z")
  await expect(page.locator(".np-answer")).toHaveCount(0)
})

test("a new notebook is ready to type in", async ({ page }) => {
  await page.goto("/app")
  await expect(page.locator(".np-paper")).toBeVisible()
  await page.getByRole("button", { name: "Notebooks", exact: true }).click()
  await page.getByRole("button", { name: "New notebook" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.locator(".np-paper")).toBeFocused()
  await page.keyboard.type("6 * 7 =>")
  await page.keyboard.press("Enter")
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("a unit after a number survives a variable of the same name", async ({ page }) => {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
  await page.keyboard.type("m = 2\nd = 5 m\nd =>")
  await expect(page.locator(".np-answer-value")).toHaveText("5 m")
  await expect(page.locator(".np-line-notice")).toContainText("unit")
})
