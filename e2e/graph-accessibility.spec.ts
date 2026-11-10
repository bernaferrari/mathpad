import {expect, test} from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

test("graph controls work without a pointer and explain the four-function limit", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => (el as any).editor.commands.setContent({type: "doc", content:
    ["f(x) = x", "g(x) = x+1", "h(x) = x+2", "j(x) = x+3", "k(x) = x+4"].map(text => ({type: "paragraph", content: [{type: "text", text}]}))}))
  await page.getByRole("button", {name: "Open the graph of k"}).click()
  const graph = page.getByRole("img", {name: /Graph of k, f, g,/})
  await expect(graph.locator("path")).toHaveCount(4)
  await expect(page.getByText("Showing 4 of 5 functions. Choose which to graph.")).toBeVisible()
  const inspect = page.getByRole("slider", {name: "Inspect graph at x"})
  await inspect.focus()
  await page.keyboard.press("ArrowRight")
  await expect(page.getByText(/f\(0\.08333333\) ≈/)).toBeVisible()
  const pan = page.getByRole("button", {name: "Move graph right"})
  await pan.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("status").filter({hasText: "Updating graph"})).toHaveCount(0)
  await expect(graph.locator("path")).toHaveCount(4)
  await page.getByRole("combobox", {name: "Function 4"}).selectOption("j")
  await expect(page.getByRole("img", {name: /Graph of k, f, g, j/}).locator("path")).toHaveCount(4)
  await expect(page.getByRole("tabpanel", {name: "Graph"}).getByText("k(x) = x+4", {exact: true})).toBeVisible()
  expect((await new AxeBuilder({page}).include('[role="tabpanel"]').analyze()).violations).toEqual([])
  for (const name of ["Zoom in", "Zoom out", "Reset view", "Move graph left", "Move graph right"]) {
    const box = await page.getByRole("button", {name}).boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
})

test("explains when graph calculations cannot start", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => (el as any).editor.commands.setContent({type: "doc", content:
    [{type: "paragraph", content: [{type: "text", text: "f(x) = x"}]}]}))
  const spark = page.getByRole("button", {name: "Open the graph of f"})
  await expect(spark).toBeVisible()
  await page.evaluate(() => { window.Worker = class { constructor() { throw new Error("Workers blocked") } } as unknown as typeof Worker })
  await spark.click()
  await expect(page.getByRole("status").filter({hasText: "Couldn't calculate the graph"})).toBeVisible()
})

test("explains when graph sampling returns only part of the range", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => (el as any).editor.commands.setContent({type: "doc", content:
    [{type: "paragraph", content: [{type: "text", text: "f(x) = x"}]}]}))
  const spark = page.getByRole("button", {name: "Open the graph of f"})
  await expect(spark).toBeVisible()
  await page.evaluate(() => {
    window.Worker = class {
      onmessage: ((event: {data: unknown}) => void) | null = null
      postMessage() { setTimeout(() => this.onmessage?.({data: [{name: "f", points: [1, 2]}]}), 0) }
      terminate() {}
    } as unknown as typeof Worker
  })
  await spark.click()
  await expect(page.getByRole("status").filter({hasText: "Only part of this range could be calculated"})).toBeVisible()
})
