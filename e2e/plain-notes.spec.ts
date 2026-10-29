import {expect, test} from "@playwright/test"

test("unmarked prose stays readable and does not interfere with assignments", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.click()
  await page.keyboard.type("The answer should be = 42\ntotal   = 42\ntotal =>\nwhat is 2+2 =>")
  const note = editor.locator("p").first()
  await expect(note).toHaveClass(/np-note/)
  await expect(note).toContainText("The answer should be = 42")
  await expect(note.locator(".np-marker")).toHaveCount(0)
  await expect(note.locator(".np-answer-error")).toHaveCount(0)
  await expect(editor.locator(".np-answer-value")).toHaveText(["42", "4"])
})
