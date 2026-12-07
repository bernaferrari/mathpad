import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"

async function write(page: Page, text: string) {
  await page.goto("/app#new")
  const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
  await notebook.click()
  await page.keyboard.insertText(text)
  return notebook
}

test("Values copies a reusable list and jumps to the current definition", async ({ page }) => {
  const notebook = await write(page, "a = [1] // original\na = [1234,5678]\na =>")
  await expect(notebook.locator(".np-answer-value")).toHaveText("[1,234, 5,678]")
  await page.getByRole("button", { name: "Values", exact: true }).click()
  await page.getByRole("button", { name: "Copy a", exact: true }).press("Enter")
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe("[1234, 5678]")
  const currentValue = page.getByTitle("Jump to a")
  await expect(currentValue).not.toContainText("original")
  await currentValue.click()
  expect(
    await notebook.evaluate((el) => {
      const { editor } = el as HTMLElement & {
        editor: { state: { selection: { $from: { parent: { textContent: string } } } } }
      }
      return editor.state.selection.$from.parent.textContent
    }),
  ).toBe("a = [1234,5678]")
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await page.keyboard.insertText("b = " + copied + " =>")
  await expect(notebook.locator(".np-answer-value").last()).toHaveText("[1,234, 5,678]")
})

test("a miniature graph opens its own binding, and a stale pin disappears", async ({ page }) => {
  const notebook = await write(page, "f(x) = x-2\nf(x) = x^2\n")
  await page.getByRole("button", { name: "Open the graph of f" }).first().click()
  const graph = page.getByRole("tabpanel")
  await expect(graph).toContainText(/f\(x\) = x\s*[−-]\s*2/)
  const root = graph.getByRole("button", { name: /Root.*2.*0/ })
  await root.click()
  await expect(graph.locator("svg text").filter({ hasText: "Root: (2, 0)" })).toBeVisible()
  await notebook.locator("p").first().click()
  await page.keyboard.press("End")
  await page.keyboard.press("Backspace")
  await page.keyboard.type("6")
  await expect(graph.locator("svg text").filter({ hasText: "Root: (2, 0)" })).toHaveCount(0)
})

test("graph view fits explicit data and inline plots offer precise keyboard coordinates", async ({ page }) => {
  const notebook = await write(page, "plot(x,0,0.001) =>\nplot(x,100,105) =>")
  const small = notebook.locator(".np-inline-plot").first()
  // Tiny ranges keep distinct tick labels instead of rounding them all to 0.
  await expect(small.locator("svg text.np-plot-tick").nth(1)).not.toHaveText("0")
  expect(new Set(await small.locator("svg text.np-plot-tick").allTextContents()).size).toBeGreaterThan(4)
  const reader = small.getByRole("slider", { name: "Inspect plotted coordinates" })
  await reader.focus()
  await reader.press("End")
  await expect(reader).toHaveAttribute("aria-valuetext", "(0.001, 0.001)")
  await page.getByRole("button", { name: "Graph", exact: true }).click()
  const panel = page.getByRole("tabpanel")
  await expect(panel.locator("svg polyline")).toHaveCount(2)
  const fits = () =>
    panel
      .locator("svg polyline")
      .last()
      .evaluate((el) => {
        if (!(el instanceof SVGPolylineElement)) return false
        const x = el.points.getItem(0).x
        return x > 0 && x < (el.ownerSVGElement?.viewBox.baseVal.width ?? 0)
      })
  expect(await fits()).toBe(true)
  await panel.getByRole("button", { name: "Move graph left" }).click()
  await panel.getByRole("button", { name: "Reset view" }).click()
  expect(await fits()).toBe(true)
})

test("literal answers open visible work and native print unfolds the rest", async ({ page }) => {
  const notebook = await write(page, "3 =>\n2+2 =>")
  await notebook.getByRole("button", { name: /^Answer 3\./ }).click()
  await expect(notebook.locator(".np-work")).toHaveCount(1)
  await expect(notebook.locator(".np-work")).toContainText("already written out")
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")))
  await expect(notebook.locator(".np-work")).toHaveCount(2)
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")))
  await expect(notebook.locator(".np-work")).toHaveCount(1)
})

test("a mixed drop retains both the photo and the text notebook", async ({ page }) => {
  const notebook = await write(page, "# Photo notebook")
  const image = readFileSync("e2e/fixtures/triangle.png").toString("base64")
  await notebook.evaluate((el, image) => {
    const transfer = new DataTransfer()
    const bytes = Uint8Array.from(atob(image), (value) => value.charCodeAt(0))
    transfer.items.add(new File([bytes], "triangle.png", { type: "image/png" }))
    transfer.items.add(new File(["# Dropped text\n2 + 2 =>"], "notes.txt", { type: "text/plain" }))
    const rect = el.getBoundingClientRect()
    el.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientX: rect.x + 5,
        clientY: rect.y + 10,
      }),
    )
  }, image)
  await expect(notebook.locator(".np-answer-value")).toHaveText("4")
  await page.getByRole("button", { name: /^Photo notebook/ }).click()
  await expect(notebook.locator(".np-image img")).toBeVisible()
})

test("Examples passes a full-page axe scan with no onboarding headings", async ({ page }) => {
  await page.goto("/app")
  await page.getByRole("button", { name: "Examples", exact: true }).click()
  await expect(page.getByRole("list", { name: "Popular examples" })).toBeVisible()
  const result = await new AxeBuilder({ page }).analyze()
  expect(result.violations.map((violation) => violation.id)).toEqual([])
})
