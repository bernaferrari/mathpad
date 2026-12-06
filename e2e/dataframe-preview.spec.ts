import { expect, test } from "@playwright/test"

test("expanded dataframe answer shows an accessible bounded table and updates its cells", async ({
  page,
}, testInfo) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  const setLines = async (value: number) =>
    editor.evaluate(
      (el, value) =>
        (el as any).editor.commands.setContent({
          type: "doc",
          content: [`data = dataframe([["name", "score"], ["Ada", ${value}], ["Lin", 9]])`, "data =>"].map((text) => ({
            type: "paragraph",
            content: [{ type: "text", text }],
          })),
        }),
      value,
    )
  await setLines(8)
  const answer = page.getByRole("button", { name: /Answer DataFrame\(2 rows\).*Show table preview/ })
  await expect(answer).toBeVisible()
  await answer.click()
  const table = page.getByRole("table", { name: "Table preview" })
  await expect(table.getByRole("columnheader", { name: "name" })).toBeVisible()
  await expect(table.getByRole("columnheader", { name: "score" })).toBeVisible()
  await expect(table.getByRole("cell", { name: "Ada" })).toBeVisible()
  await expect(table.getByRole("cell", { name: "8" })).toBeVisible()
  await expect(page.locator(".np-data-note")).toHaveText("Showing 2 of 2 rows and 2 of 2 columns.")
  await page.screenshot({ path: testInfo.outputPath("dataframe-preview.png") })
  await editor.evaluate((el) => {
    const editor = (el as any).editor
    const first = editor.state.doc.firstChild.textContent
    const offset = first.indexOf('"Ada", 8') + '"Ada", '.length
    editor.view.dispatch(editor.state.tr.insertText("10", offset + 1, offset + 2))
  })
  await expect(table.getByRole("cell", { name: "10" })).toBeVisible()
})
