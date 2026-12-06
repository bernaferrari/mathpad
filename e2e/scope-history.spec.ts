import { expect, test } from "@playwright/test"

test("a long notebook receives compact scopes and preserves historical work after an edit", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  const lines = Array.from({ length: 1500 }, (_, i) => `v${i} = ${i}`)
  lines.push("v1499 + v0 =>")
  const setLines = async (source: string[]) =>
    paper.evaluate((element, source) => {
      ;(element as any).editor.commands.setContent({
        type: "doc",
        content: source.map((text) => ({
          type: "paragraph",
          content: [{ type: "text", text }],
        })),
      })
    }, source)
  await setLines(lines)
  const answer = paper.locator("p").last()
  await expect(answer.locator(".np-answer-value")).toHaveText("1,499", { timeout: 10_000 })
  await answer.locator("button.np-answer").click()
  await expect(answer.locator(".np-work")).toContainText("1,499 + 0")
  await paper.evaluate((element) => {
    const editor = (element as any).editor
    editor.state.doc.forEach((node: { textContent: string }, pos: number, index: number) => {
      if (index !== 1499) return
      const from = pos + 1 + node.textContent.lastIndexOf("1499")
      editor.view.dispatch(editor.state.tr.insertText("1500", from, from + 4))
    })
  })
  await expect(answer.locator(".np-answer-value")).toHaveText("1,500", { timeout: 10_000 })
  // The same paragraph position remains unfolded through a suffix edit.
  await expect(answer.locator(".np-work")).toContainText("1,500 + 0")
})
