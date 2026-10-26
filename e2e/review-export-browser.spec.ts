import {expect, test} from "@playwright/test"
import {readFileSync} from "node:fs"

test("download retains full answers and inline comments", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  const longText = "x".repeat(700)
  await editor.evaluate((el, longText) => {
    const editor = (el as any).editor
    const lines = [`long = "${longText}"`, "long => // full value", "1 == 1 => # comparison"]
    editor.commands.setContent({type: "doc", content: lines.map(text => ({type: "paragraph", content: [{type: "text", text}]}))})
  }, longText)
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveCount(2)
  await expect(answers.nth(0)).toContainText("…")
  await expect(answers.nth(1)).toHaveText("true")
  await page.getByRole("button", {name: "Export", exact: true}).click()
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", {name: "Download as text"}).click()
  const path = await (await download).path()
  expect(readFileSync(path!, "utf8")).toBe(`long = "${longText}"\nlong => ${longText} // full value\n1 == 1 => true # comparison`)
})
