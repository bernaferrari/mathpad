import { expect, test } from "@playwright/test"

test("CSV import creates a runnable notebook, preserves the current notebook, and survives reload", async ({
  page,
}) => {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
  await page.keyboard.type("# Existing work\n6 * 7 =>")
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: "measurements.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("sample,value\nA,2\nB,4\nC,6"),
  })
  await expect(page.locator(".np-paper")).toContainText("# measurements")
  await expect(page.locator(".np-answer-value")).toContainText(["3", "4", "2", "6"])
  await page.getByRole("button", { name: /Show table preview/ }).click()
  const preview = page.getByRole("table", { name: "Table preview" })
  await expect(preview.getByRole("columnheader")).toHaveText(["sample", "value"])
  await expect(preview.getByRole("cell")).toHaveText(["A", "2", "B", "4", "C", "6"])
  await page.reload()
  await expect(page.locator(".np-answer-value")).toContainText(["3", "4", "2", "6"])
  const saved = await page.evaluate(() => Object.values(localStorage).join("\n"))
  expect(saved).toContain("Existing work")
  expect(saved).toContain("6 * 7")
})

test("malformed CSV reports the problem without replacing current work", async ({ page }) => {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
  await page.keyboard.type("6 * 7 =>")
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,name\nA,B"),
  })
  await expect(page.getByText("CSV column names must be nonempty and unique.")).toBeVisible()
  await expect(page.locator(".np-answer-value")).toHaveText("42")
})
