import { expect, test } from "@playwright/test"

test.describe("on a phone", () => {
  test("the math key row inserts symbols at the caret", async ({ page }) => {
    await page.goto("/app#new")
    const paper = page.locator(".np-paper")
    await paper.tap()
    await page.keyboard.type("6")
    await page.getByRole("button", { name: "Times" }).tap()
    await page.keyboard.type("7")
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-paper > p").first()).toContainText("6 * 7 =>")
    await expect(page.locator(".np-answer-value")).toHaveText("42")
  })

  test("√ key inserts sqrt() with the caret inside", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.getByRole("button", { name: "Square root" }).tap()
    await page.keyboard.type("49")
    await page.getByRole("button", { name: "Close bracket" }).tap()
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-paper > p").first()).toContainText("sqrt(49) =>")
    await expect(page.locator(".np-answer-value")).toHaveText("7")
  })

  test("the side panel opens as a sheet", async ({ page }) => {
    await page.goto("/app")
    await page.getByRole("button", { name: /Values, graph/ }).tap()
    await expect(page.getByRole("tab", { name: "Graph" })).toBeVisible()
  })

  test("landing page fits the screen", async ({ page }) => {
    await page.goto("/")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})

test("a phone can discover examples, calculate, and read syntax without horizontal scrolling", async ({page}) => {
  await page.goto("/app#new")
  await page.getByRole("button", {name: "Try 6 × 7", exact: true}).tap()
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await page.getByRole("button", {name: "Examples", exact: true}).tap()
  const search = page.getByLabel("What would you like to calculate?")
  await search.fill("average")
  await page.getByRole("button", {name: /Average.*add to notebook/}).tap()
  await expect(page.getByLabel("What would you like to calculate?")).not.toBeVisible()
  await expect(page.locator(".np-answer-value").last()).toHaveText("18")
  await page.getByRole("button", {name: "Examples", exact: true}).tap()
  await search.fill("")
  await page.locator("summary", {hasText: "How to write math"}).tap()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test("the phone header shows the notebook name and the keypad reveals more keys", async ({page}) => {
  await page.goto("/app#template=welcome")
  const title = page.getByRole("heading", {level: 1, name: "Welcome to MathPad"})
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole("button", {name: "More math keys", exact: true}).tap()
  const pi = page.getByRole("button", {name: "Pi", exact: true})
  await expect(pi).toBeInViewport()
  await page.getByRole("button", {name: "More notebook actions", exact: true}).tap()
  await expect(page.getByRole("menuitem", {name: "Download as text", exact: true})).toBeVisible()
})


test("phone header stays on one row and numbers allow vertical scrolling", async ({page, browserName}) => {
  await page.goto("/app#template=welcome")
  await expect(page.locator("button.np-answer")).toBeVisible()
  const header = await page.locator("main > header").boundingBox()
  expect(header!.height).toBeLessThanOrEqual(56)
  await expect(page.locator("main > header").getByRole("button", {name: "Examples", exact: true})).toBeInViewport()
  expect(await page.locator(".np-num:visible").first().evaluate(el => getComputedStyle(el).touchAction)).toBe("pan-y")
  await page.screenshot({path: `test-results/audit-phone-${browserName}.png`, fullPage: false})
})


test("phone controls have touch targets and editing a longer notebook stays responsive", async ({page, browserName}) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper[contenteditable]")
  await expect(paper).toBeVisible()
  for (const button of await page.locator("main > header button:visible").all()) {
    const box = await button.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
  const samples = await paper.evaluate(async el => {
    const editor = (el as any).editor
    const lines = ["# Semester notes", ...Array.from({length: 80}, (_, i) => `v${i} = ${i} * 2 =>`)]
    editor.commands.setContent({type: "doc", content: lines.map(text => ({type: "paragraph", content: [{type: "text", text}]}))})
    editor.commands.setTextSelection(editor.state.doc.content.size-1)
    const times: number[] = []
    for (const char of "123456") {
      const started = performance.now()
      editor.view.dispatch(editor.state.tr.insertText(char))
      await new Promise(resolve => requestAnimationFrame(resolve))
      times.push(performance.now() - started)
    }
    return times
  })
  const median = samples.sort((a,b) => a-b)[Math.floor(samples.length/2)]
  console.log(`${browserName} mobile, 80 lines: median edit ${median.toFixed(1)} ms`)
  expect(median).toBeLessThan(50)
  await expect(paper.locator("button.np-answer").first()).toContainText("0")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
