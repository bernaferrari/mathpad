import { expect, test } from "@playwright/test"

test("dependency recalculation updates chains and preserves answers through a note edit", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  const source = ["a = 2", "b = a * 3", "sum(1..1500) =>", "c = b + 1", "c =>"]
  await paper.evaluate(
    (element, source) =>
      (element as any).editor.commands.setContent({
        type: "doc",
        content: source.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
      }),
    source,
  )
  await expect(paper.locator("p").nth(2).locator(".np-answer-value")).toHaveText("1,125,750")
  await expect(paper.locator("p").nth(4).locator(".np-answer-value")).toHaveText("7")
  await paper.evaluate((element) => {
    const editor = (element as any).editor
    editor.view.dispatch(editor.state.tr.insertText("20", 5, 6))
  })
  await expect(paper.locator("p").nth(4).locator(".np-answer-value")).toHaveText("61")
  await expect(paper.locator("p").nth(2).locator(".np-answer-value")).toHaveText("1,125,750")
  await paper.evaluate((element) => {
    const editor = (element as any).editor
    editor.commands.insertContentAt(0, {
      type: "paragraph",
      content: [{ type: "text", text: "// note inserted above the calculations" }],
    })
  })
  await expect(paper.locator("p").nth(5).locator(".np-answer-value")).toHaveText("61")
  await expect(paper.locator("p").nth(3).locator(".np-answer-value")).toHaveText("1,125,750")
})
