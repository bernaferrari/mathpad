import { expect, test } from "@playwright/test"

test("unmarked prose stays readable and does not interfere with assignments", async ({ page }) => {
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

test("typing an interpolation sentence never flickers to math", async ({ page }) => {
  await page.goto("/app#template=projectile")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  // The real range answer, extracted — never hardcoded.
  const rangeLine = editor.locator("p").filter({ hasText: "range =" }).first()
  await expect(rangeLine).toBeVisible()
  const answer = rangeLine.locator(".np-answer-value")
  await expect(answer).toBeVisible({ timeout: 10000 })
  const rangeResult = (await answer.textContent()) ?? ""
  expect(rangeResult.length).toBeGreaterThan(0)

  // Append a new paragraph by keyboard only and type the reported sentence.
  await editor.locator("p").last().click()
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  const sentence = "thanks for your ${range} s"
  await page.keyboard.type(sentence)

  const line = editor.locator("p", { hasText: "thanks for your" })
  const assertNoteState = async (expected: string) => {
    await expect(line).toHaveClass(/np-note/)
    // The known reference stays exact highlighted syntax on the caret line.
    await expect(line.locator("span.np-var", { hasText: "${range}" })).toHaveCount(1)
    // No math projection, no error, no suggestion popup.
    await expect(line.locator(".np-active-notation")).toHaveCount(0)
    await expect(line.locator(".np-answer-error")).toHaveCount(0)
    await expect(page.locator(".np-suggest")).toHaveCount(0)
    // The caret is still at the end of the typed text.
    const caret = await page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      const last = ed.state.doc.lastChild
      return ed.state.selection.from - (ed.state.doc.content.size - last.nodeSize + 1)
    })
    expect(caret).toBe(expected.length)
    // The document bytes are exactly what was typed.
    const text = await page.evaluate(
      () => (document.querySelector(".np-paper") as any).editor.state.doc.lastChild.textContent,
    )
    expect(text).toBe(expected)
  }
  await assertNoteState(sentence)
  await page.keyboard.type("e")
  await assertNoteState(`${sentence}e`)
  await page.keyboard.press("Backspace")
  await assertNoteState(sentence)

  // Leaving the line: the reference becomes the live value chip.
  await page.keyboard.press("Enter")
  await expect(line.locator(".np-inline-val")).toHaveText(rangeResult)
})
