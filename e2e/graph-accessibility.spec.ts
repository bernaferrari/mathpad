import {expect, test} from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"

test("graph controls work without a pointer and explain the four-function limit", async ({page}, testInfo) => {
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
  const picker = page.getByRole("combobox", {name: "Function 4"})
  if (testInfo.project.use.isMobile) {
    // Coarse pointers zoom inputs smaller than 16px — the picker is a form control.
    expect(await picker.evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
  }
  await picker.selectOption("j")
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

test("graph features pin and unpin from the keyboard without SVG tab stops", async ({page}, testInfo) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => (el as any).editor.commands.setContent({type: "doc", content:
    [{type: "paragraph", content: [{type: "text", text: "f(x) = x^2 - 4"}]}]}))
  await page.getByRole("button", {name: "Open the graph of f"}).click()
  const pin = page.getByRole("combobox", {name: "Pinned feature"})
  await expect(pin).toBeVisible()
  // Sampled exactly on the default [-10, 10] grid: roots at ±2, minimum at 0.
  await expect(pin.locator("option")).toContainText(["No pinned feature", "Root: (-2, 0)", "Root: (2, 0)", "Min: (0, -4)"])
  // Every feature is reachable through this one select; the SVG circles are not tab stops.
  expect(await page.locator("[role=tabpanel] svg circle[tabindex]").count()).toBe(0)
  const label = "Root: (2, 0)"
  const svg = page.locator("[role=tabpanel] svg").first()
  if (testInfo.project.use.isMobile) {
    // Mobile browsers own the picker UI; arrow keys don't drive a closed select there.
    await pin.selectOption({label})
  } else {
    // Native keyboard typeahead: headless Chromium never opens the select
    // popup for arrow keys, but typing a letter jumps between options and
    // fires real change events — repeated letters cycle the matches.
    await pin.focus()
    await pin.press("r")
    await pin.press("r")
    await expect(pin.locator("option:checked")).toHaveText(label)
  }
  await expect(svg.getByText(label, {exact: true})).toBeVisible()
  if (testInfo.project.use.isMobile) {
    await pin.selectOption("")
  } else {
    // Let the typeahead buffer expire, then "n" jumps to No pinned feature.
    await page.waitForTimeout(1200)
    await pin.press("n")
  }
  await expect(pin.locator("option:checked")).toHaveText("No pinned feature")
  await expect(svg.getByText(label, {exact: true})).toHaveCount(0)
})
