import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"

test("download retains full answers and inline comments", async ({ page }) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  const longText = "x".repeat(700)
  await editor.evaluate((el, longText) => {
    const editor = (el as any).editor
    const lines = [`long = "${longText}"`, "long => // full value", "1 == 1 => # comparison"]
    editor.commands.setContent({
      type: "doc",
      content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
    })
  }, longText)
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveCount(2)
  await expect(answers.nth(0)).toContainText("…")
  await expect(answers.nth(1)).toHaveText("true")
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "Download as text" }).click()
  const path = await (await download).path()
  expect(readFileSync(path!, "utf8")).toBe(
    `long = "${longText}"\nlong => ${longText} // full value\n1 == 1 => true # comparison`,
  )
})

test("the notebook, clipboard and print use the same precision marks", async ({ page }) => {
  await page.goto("/app#new")
  const editor = page.getByRole("textbox", { name: "Notebook", exact: true })
  await editor.click()
  await page.keyboard.insertText('1/4 =>\n1/3 =>\nsqrt(2) =>\nroot = solve("exp(x) - 2 = 0") =>')
  await expect(editor.locator(".np-answer-value")).toHaveText([
    "0.25",
    "0.3333",
    "1.4142",
    // A solution marks its own rounded root: x ≈ 0.6931.
    "x ≈ 0.6931",
  ])
  await expect(editor.locator(".np-answer-notice")).toHaveText("Numerical search may miss other roots")
  await expect(editor.locator("button.np-answer[data-approximate]")).toHaveCount(2)
  await expect(editor.locator("button.np-answer").nth(1)).toHaveAccessibleName(/Approximate answer/)
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  await page.getByRole("menuitem", { name: "Copy with answers" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("1/3 => ≈ 0.3333")
  for (const media of ["screen", "print"] as const) {
    await page.emulateMedia({ media })
    const arrows = editor.locator(".np-result-arrow")
    await expect(arrows).toHaveText(["=>", "=>", "=>", "=>"])
    expect(await arrows.first().evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none")
    const estimates = editor.locator(".np-answer-relation:visible")
    await expect(estimates).toHaveText(["≈", "≈"])
  }
})

test("a preview can download its answers before idle editor hydration", async ({ page }) => {
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  await demo.getByRole("tab", { name: "Pizza" }).click()
  await expect(demo.getByRole("textbox")).toHaveCount(0)
  const download = page.waitForEvent("download")
  await demo.getByRole("button", { name: "Download Pizza night with answers" }).click()
  const path = await (await download).path()
  const text = readFileSync(path!, "utf8")
  expect(text).toContain("slices = pizzas * 8 => 24")
  expect(text).toContain("cost / friends => 8.7")
})
