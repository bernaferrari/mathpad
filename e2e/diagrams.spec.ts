import { expect, test, type Page } from "@playwright/test"

async function setNotebook(page: Page, text: string) {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  await paper.evaluate((el, t) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: t
        .split("\n")
        .map((line: string) => ({ type: "paragraph", ...(line ? { content: [{ type: "text", text: line }] } : {}) })),
    })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  }, text)
}

test("a template's pie chart follows the numbers", async ({ page }) => {
  await page.goto("/app#template=budget")
  const pie = page.locator(".np-diagram svg.pele-pie")
  await expect(pie).toBeVisible()
  // The Mermaid source is hidden while the diagram shows.
  await expect(page.locator(".np-paper > p", { hasText: "pie title Monthly spending" })).toBeHidden()
  const before = await pie.textContent()

  const rent = page.locator(".np-paper > p", { hasText: "rent = 650" }).locator("[data-np-num]:visible")
  const box = (await rent.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => page.locator(".np-diagram svg.pele-pie").textContent()).not.toBe(before)
})

test("clicking a diagram opens its source with a live preview", async ({ page }) => {
  await setNotebook(page, "```mermaid\nflowchart LR\n  A[Read] --> B[Think]\n```\n\nafter = 1")
  const diagram = page.locator(".np-diagram")
  await expect(diagram.locator("svg.pele-flowchart")).toBeVisible()
  await expect(diagram.getByRole("button", { name: "Edit diagram source" })).toBeAttached()
  await diagram.click()
  await expect(page.locator(".np-paper > p", { hasText: "flowchart LR" })).toBeVisible()
  await expect(page.locator(".np-diagram-preview svg")).toBeVisible()
  // Edit the source: the preview redraws.
  await page.keyboard.press("End")
  await page.locator(".np-paper").evaluate((el) => {
    const v = (el as any).editor.view
    let pos = -1
    v.state.doc.forEach((n: any, o: number, i: number) => {
      if (i === 2) pos = o + 1 + n.textContent.length
    })
    v.dispatch(v.state.tr.insertText(" --> C[Write]", pos))
  })
  await expect(page.locator(".np-diagram-preview svg")).toContainText("Write")
})

test("a missing value is explained, not drawn", async ({ page }) => {
  await setNotebook(page, '```mermaid\npie\n  "A" : ${nope}\n```\n\nafter = 1')
  await expect(page.locator(".np-diagram-problem")).toHaveText("${nope}: “nope” isn’t defined yet")
})

test("hostile diagrams can't run code or phone home", async ({ page }) => {
  const dialogs: string[] = []
  page.on("dialog", (d) => {
    dialogs.push(d.message())
    void d.dismiss()
  })
  const outside: string[] = []
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost")) outside.push(r.url())
  })
  await setNotebook(
    page,
    [
      "```mermaid",
      "flowchart LR",
      '  A["<img src=x onerror=alert(1)><script>alert(2)</script>"] --> B',
      '  C@{ img: "https://example.org/track.png", label: "pic" }',
      '  click A href "javascript:alert(3)"',
      "```",
      "",
      "after = 1",
    ].join("\n"),
  )
  await expect(page.locator(".np-diagram svg")).toBeVisible()
  await page.locator(".np-diagram").click({ position: { x: 20, y: 20 } })
  await page.waitForTimeout(500)
  const html = await page.locator(".np-diagram").first().innerHTML()
  expect(html).not.toMatch(/<script/i)
  expect(html).not.toMatch(/\son[a-z]+=/i)
  expect(html).not.toMatch(/javascript:/i)
  expect(await page.locator(".np-diagram image, .np-diagram img").count()).toBe(0)
  expect(dialogs).toEqual([])
  expect(outside).toEqual([])
})

test("comma-decimal students: diagram text is left alone", async ({ browser }) => {
  const context = await browser.newContext({ locale: "pt-BR" })
  const page = await context.newPage()
  await page.goto("/app#template=budget")
  await expect(page.locator(".np-diagram svg.pele-pie")).toBeVisible()
  await expect(page.locator(".np-paper")).toContainText('"Rent" : ${rent}')
  await context.close()
})
