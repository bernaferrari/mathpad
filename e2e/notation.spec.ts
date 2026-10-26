import { expect, test, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)

test("lines you aren't editing read as notation; clicking one edits it", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("r = 3")
  await page.keyboard.press("Enter")
  await page.keyboard.type("area = pi * r^2 / 2 =>")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")

  const area = line(page, 1)
  await expect(area.locator(".np-typeset mfrac")).toBeVisible()
  await expect(area.locator(".np-typeset msup")).toBeVisible()
  await expect(area.locator(".np-typeset")).toContainText("π")
  await expect(area.locator(".np-answer-value")).toHaveText("14.1372")

  await area.locator(".np-typeset mi").first().click()
  await expect(area.locator(".np-typeset")).toHaveCount(0)
  await expect(area).toContainText("area = pi * r^2 / 2 =>")
})

test("numbers in notation stay draggable", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("r = 3")
  await page.keyboard.press("Enter")
  await page.keyboard.type("r * 2 =>")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")

  const num = line(page, 0).locator(".np-typeset mn.np-num")
  await expect(num).toHaveText("3")
  const box = (await num.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()

  await expect(line(page, 1).locator(".np-answer-value")).not.toHaveText("6")
  await expect(line(page, 0).locator(".np-typeset mn.np-num")).not.toHaveText("3")
})

test("the command menu switches back to plain text", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("x = 1/2")
  await page.keyboard.press("Enter")
  await expect(line(page, 0).locator(".np-typeset mfrac")).toBeVisible()

  await page.keyboard.press("ControlOrMeta+k")
  await page.getByPlaceholder("Type a command or notebook name…").fill("plain text")
  await page.getByRole("option", { name: /notation and plain text/ }).click()
  await expect(page.locator(".np-typeset")).toHaveCount(0)
  await expect(line(page, 0)).toBeVisible()
  await expect(line(page, 0)).toContainText("x = 1/2")
})

test("clicking a displayed number selects its source value without merging lines", async ({page}) => {
  await page.goto("/app#template=welcome")
  const quantity = page.locator(".np-paper > p", {hasText: "qty = 4"})
  await quantity.locator("[data-np-num]:visible").click()
  await page.keyboard.press("Backspace")
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", {hasText: "price = 12.50"})).toHaveCount(1)
  await expect(page.locator(".np-paper > p", {hasText: "qty = 5"})).toHaveCount(1)
  await expect(page.locator(".np-paper > p", {hasText: "total = price"}).locator(".np-answer-value")).toHaveText("62.50 USD")
})

test("number replacement and answer expansion follow their source after an earlier edit", async ({page}) => {
  await blankNotebook(page)
  await page.keyboard.type("// note\nx = 4\nx * 2 =>\n")
  await page.locator(".np-paper").evaluate((el) => (el as any).editor.commands.setTextSelection(4))
  await page.keyboard.type("a longer ")
  const variable = page.locator(".np-paper > p", {hasText: "x = 4"})
  await variable.locator("[data-np-num]:visible").click()
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", {hasText: "x = 5"})).toHaveCount(1)
  const answer = page.locator(".np-answer-value")
  await expect(answer).toHaveText("10")
  await answer.click()
  await expect(page.locator(".np-work")).toContainText("5 × 2")
})
