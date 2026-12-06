import { expect, test } from "@playwright/test"

test("diagram keyboard controls activate independently of the diagram", async ({ page }) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate((el) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: ["```mermaid", "flowchart LR", "  A --> B", "```", "after = 1"].map((text) => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      })),
    })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  })
  const diagram = page.getByRole("button", { name: /Diagram — press Enter/ })
  await expect(diagram.locator("svg")).toBeVisible()
  // The renderer may add zoom controls or links; exercise the same nested-button event path.
  await diagram.evaluate((el) => {
    const button = document.createElement("button")
    button.textContent = "Zoom test"
    button.addEventListener("click", () => button.setAttribute("data-activated", "yes"))
    el.appendChild(button)
  })
  const control = page.getByRole("button", { name: "Zoom test" })
  await control.focus()
  await page.keyboard.press("Enter")
  await expect(control).toHaveAttribute("data-activated", "yes")
  await expect(page.locator(".np-paper > p", { hasText: "flowchart LR" })).toBeHidden()
  await diagram.focus()
  await page.keyboard.press("Space")
  await expect(page.locator(".np-paper > p", { hasText: "flowchart LR" })).toBeVisible()
})
