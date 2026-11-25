import { expect, test, type Page } from "@playwright/test"

/**
 * Caret at the very end of the notebook, with keyboard focus. TipTap's
 * focus() moves the caret now but focuses on the next frame — wait for it,
 * or the first keystrokes go to <body>.
 */
async function caretAtEnd(page: Page) {
  await page.locator(".np-paper").evaluate((el) => (el as any).editor.commands.focus("end"))
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains("np-paper"))).toBe(true)
}

/** A fresh, empty notebook with the caret in it. */
async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  await paper.click()
  return paper
}

const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)
const popup = (page: Page) => page.locator(".np-suggest")

test.describe("landing page", () => {
  test("explains itself and opens the app", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Math that shows its work")
    await page.getByRole("link", { name: "Start writing", exact: true }).click()
    await expect(page).toHaveURL(/\/app$/)
    await expect(page.locator(".np-paper")).toContainText("Welcome to MathPad")
  })

  test("fits on a narrow screen and opens a working editor", async ({page}) => {
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => {
      if (message.type() === "error" || message.text().startsWith("Base UI:")) errors.push(message.text())
    })
    await page.setViewportSize({width: 320, height: 720})
    await page.goto("/")
    const preview = page.getByLabel("Notebook preview")
    await expect(preview.locator(".np-answer-value")).toHaveText(["24", "4.8", "43.5", "8.7"])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await page.getByRole("link", {name: "See how it works"}).click()
    await expect(page).toHaveURL(/#how$/)
    await page.getByRole("link", {name: "Open MathPad", exact: true}).first().click()
    const editor = page.getByRole("textbox", {name: "Notebook", exact: true})
    await expect(editor.locator(".np-answer-value")).toHaveText("50.00 USD")
    await expect(editor.locator(".np-answer-error")).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("the live demo keeps the visitor's edit, opens the work, and resets on request", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/")
    await page.getByRole("button", { name: "Try the live notebook" }).click()
    const demo = page.getByRole("region", { name: "Interactive example" })
    const notebook = demo.getByRole("textbox", { name: "Notebook" })
    const pizzas = notebook.locator("p").nth(1).locator("[data-np-num]:visible")
    await expect(pizzas).toHaveText("3")
    await pizzas.click()
    await page.keyboard.type("6")
    await expect(notebook.locator(".np-answer-value")).toHaveText(["48", "9.6", "87", "17.4"])
    await notebook.getByRole("button", { name: /Answer 9\.6/ }).click()
    await expect(notebook.locator(".np-work")).toContainText("48 ÷ 5")
    await demo.getByRole("button", { name: "Reset example" }).click()
    await expect(notebook.locator(".np-answer-value")).toHaveText(["24", "4.8", "43.5", "8.7"])
  })
})

test("notebook tools keep the title visible and return keyboard focus", async ({ page }) => {
  await page.goto("/app")
  const title = page.locator("main > header h1")
  const examples = page.getByRole("button", { name: "Examples", exact: true })
  await expect(title).toHaveText("Welcome to MathPad")

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await examples.press("Enter")
    const tab = page.getByRole("tab", { name: "Examples", selected: true })
    await expect(tab).toBeFocused()
    expect(await title.evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true)
    await page.keyboard.press("Escape")
    await expect(tab).toBeHidden()
    await expect(examples).toBeFocused()
  }
})

test.describe("writing math", () => {
  test("variables, answers and suggestions of your own names", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("speed = 12")
    await page.keyboard.press("Enter")
    await page.keyboard.type("time = 3")
    await page.keyboard.press("Enter")
    await page.keyboard.type("dist = speed * ti")
    await expect(popup(page)).toContainText("time")
    await page.keyboard.press("Tab")
    await page.keyboard.type(" =>")
    await expect(line(page, 2)).toContainText("dist = speed * time =>")
    await expect(line(page, 2).locator(".np-answer-value")).toHaveText("36")
  })

  test("functions: Enter inserts sqrt() and typing ) steps over", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("sqr")
    await expect(popup(page)).toContainText("Square root")
    await page.keyboard.press("Enter")
    await page.keyboard.type("81)")
    await page.keyboard.type(" =>")
    await expect(line(page, 0)).toContainText("sqrt(81) =>")
    await expect(line(page, 0).locator(".np-answer-value")).toHaveText("9")
  })

  test("search by meaning: average finds mean", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("avera")
    await expect(popup(page).getByRole("option").first()).toContainText("mean")
    await expect(popup(page)).toContainText("mean([4, 8, 15]) → 9")
  })

  test("Space and Escape leave the word alone", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("integral")
    await expect(popup(page)).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(popup(page)).toBeHidden()
    await page.keyboard.type(" ")
    await page.keyboard.type("of")
    await expect(line(page, 0)).toHaveText("integral of")
  })

  test("Enter still makes a new line when nothing needs completing", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("x = 5")
    await page.keyboard.press("Enter")
    await page.keyboard.type("x")
    await page.keyboard.press("Enter")
    await expect(page.locator(".np-paper > p")).toHaveCount(3)
  })

  test("mistakes get a kind explanation", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("force = mass * 2 =>")
    await page.keyboard.press("Escape")
    await expect(line(page, 0)).toContainText("“mass” isn’t defined yet")
    await expect(line(page, 0)).toContainText("Give it a value on a line above")
  })

  test("Greek names show as symbols", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("theta = 30")
    await page.keyboard.press("Enter")
    await expect(line(page, 0).locator(".np-greek")).toHaveAttribute("data-glyph", "θ")
  })
})

test.describe("show your work", () => {
  test("clicking an answer unfolds the steps; Copy LaTeX copies them", async ({ page }) => {
    await page.goto("/app#template=welcome")
    const total = page.locator(".np-paper > p", { hasText: "total = price" })
    await total.getByRole("button", { name: /Answer 50/ }).click()
    const work = total.locator(".np-work")
    await expect(work).toContainText("price × qty")
    await expect(work).toContainText("12.50 USD) × 4")
    await work.getByRole("button", { name: "Copy LaTeX" }).click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toContain("\\mathrm{price} \\times \\mathrm{qty}")
  })
})

test.describe("keyboard", () => {
  test("⌘/Ctrl+Enter shows and hides the work for the current line", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("a = 6")
    await page.keyboard.press("Enter")
    await page.keyboard.type("a * 7 =>")
    await page.keyboard.press("Escape")
    await page.keyboard.press("ControlOrMeta+Enter")
    await expect(page.locator(".np-work")).toContainText("6 × 7")
    await page.keyboard.press("ControlOrMeta+Enter")
    await expect(page.locator(".np-work")).toHaveCount(0)
    // It didn't split the line
    await expect(page.locator(".np-paper > p")).toHaveCount(2)
  })
})

test.describe("drag to explore", () => {
  test("dragging a number updates every answer", async ({ page }) => {
    await page.goto("/app#template=welcome")
    const qty = page.locator(".np-paper > p", { hasText: "qty = 4" }).locator("[data-np-num]:visible")
    const box = (await qty.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    // Dragging right raised qty; the total follows (price is 12.50).
    const qtyNow = page.locator(".np-paper > p").filter({ hasText: /qty = \d/ }).first().locator("[data-np-num]:visible")
    await expect(qtyNow).not.toHaveText("4")
    const newQty = Number(await qtyNow.textContent())
    expect(newQty).toBeGreaterThan(4)
    await expect(page.locator(".np-paper > p", { hasText: "total = price" }).locator(".np-answer-value")).toHaveText(
      `${(12.5 * newQty).toFixed(2)} USD`,
    )
  })
})

test.describe("library", () => {
  test("notebooks persist across reloads and are named by their first line", async ({ page }) => {
    await blankNotebook(page)
    await page.keyboard.type("# Chem lab 3")
    await page.keyboard.press("Enter")
    await page.keyboard.type("n = 2")
    await page.waitForTimeout(600)
    await page.reload()
    await expect(page.locator(".np-paper")).toContainText("n = 2")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chem lab 3")
    await expect(page).toHaveTitle("Chem lab 3 · MathPad")
  })

  test("empty notebooks are preserved when you leave them", async ({ page }) => {
    await page.goto("/app")
    await expect(page.locator(".np-paper")).toBeVisible()
    const before = await page.getByRole("navigation", { name: "Notebooks" }).locator("li").count()
    await page.getByRole("button", { name: "New notebook" }).click()
    await page.getByRole("button", { name: "New notebook" }).click()
    await expect(page.getByRole("navigation", { name: "Notebooks" }).locator("li")).toHaveCount(before + 2)
  })
})

test.describe("sharing", () => {
  test("a share link gives a classmate their own copy", async ({ page, browser }) => {
    await blankNotebook(page)
    await page.keyboard.type("# Shared homework")
    await page.keyboard.press("Enter")
    await page.keyboard.type("answer = 6 * 7 =>")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Share", exact: true }).click()
    await expect(page.getByText("Share link copied")).toBeVisible()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    expect(url).toMatch(/\/app#nb=/)

    const classmate = await browser.newContext()
    const other = await classmate.newPage()
    await other.goto(url)
    await expect(other.locator(".np-paper")).toContainText("answer = 6 * 7")
    await expect(other.locator(".np-answer-value")).toHaveText("42")
    await expect(other).toHaveURL(/\/app$/)
    await classmate.close()
  })
})

test.describe("worldwide numbers", () => {
  test("a Brazilian student gets comma decimals end to end", async ({ browser }) => {
    const context = await browser.newContext({ locale: "pt-BR" })
    const page = await context.newPage()
    await page.goto("/app#template=welcome")
    await expect(page.locator(".np-paper")).toContainText("price = 12,50")
    await page.getByRole("button", {name: "Examples", exact: true}).click()
    await page.getByLabel("What would you like to calculate?").fill("average")
    await page.getByRole("button", {name: /Average.*add to notebook/}).click()
    await expect(page.locator(".np-paper")).toContainText("data = [4; 8; 15; 16; 23; 42]")
    await expect(page.locator(".np-paper > p", {hasText: "mean(data)"}).locator(".np-answer-value")).toHaveText("18")
    await page.getByRole("button", {name: "Close panel", exact: true}).click()
    // Put the caret at the very end (End/Cmd+End differ across platforms).
    await caretAtEnd(page)
    await page.keyboard.press("Enter")
    await page.keyboard.type("notas = [7,5; 8; 9,25]")
    await page.keyboard.press("Enter")
    await page.keyboard.type("mean(notas) =>")
    await page.keyboard.press("Escape")
    await expect(page.locator(".np-paper > p").last().locator(".np-answer-value")).toHaveText("8,25")
    await context.close()
  })
})

test("a mistyped link lands on a friendly page", async ({ page }) => {
  const res = await page.goto("/no-such-page")
  expect(res?.status()).toBe(404)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn’t in the notebook")
  await page.getByRole("link", { name: "Open MathPad" }).click()
  await expect(page).toHaveURL(/\/app$/)
})
