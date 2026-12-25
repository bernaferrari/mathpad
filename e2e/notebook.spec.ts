import { readFileSync } from "node:fs"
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
    await page.getByRole("link", { name: "Get started", exact: true }).first().click()
    await expect(page).toHaveURL(/\/app$/)
    await expect(page.locator(".np-paper")).toContainText("Welcome to MathPad")
  })

  test("fits on a narrow screen and opens a working editor", async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error" || message.text().startsWith("Base UI:")) errors.push(message.text())
    })
    await page.setViewportSize({ width: 320, height: 720 })
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    await expect(demo.locator(".np-answer-value:visible")).toHaveText(["4.0816", "20.4082"])
    await expect(demo.locator(".np-inline-plot:visible")).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.getByRole("link", { name: "Get started", exact: true }).first().click()
    await expect(page).toHaveURL(/\/app$/)
    const editor = page.getByRole("textbox", { name: "Notebook", exact: true })
    await expect(editor.getByRole("button", { name: /^Answer 50\.00 USD/ })).toBeVisible()
    await expect(editor.getByRole("img", { name: "Graph of share from 1 to 9" })).toBeVisible()
    await expect(editor.locator(".np-answer-error")).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("the live demo keeps the visitor's edit, opens the work, and resets on request", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    await demo.getByRole("tab", { name: "Pizza" }).click()
    const notebook = demo.getByRole("textbox", { name: "Notebook" })
    await expect(notebook).toBeVisible()
    const pizzas = notebook.locator("p").nth(1).locator("[data-np-num]:visible")
    await expect(pizzas).toHaveText("3")
    await pizzas.click()
    await page.keyboard.type("6")
    await expect(notebook.locator(".np-answer-value")).toHaveText(["48", "9.6", "87", "17.4"])
    await notebook.getByRole("button", { name: /Answer 9\.6/ }).click()
    const work = notebook.locator(".np-work")
    await expect(work).toBeVisible()
    const frac = work.locator("mfrac", { hasText: "48" }).first()
    await expect(frac).toContainText("48")
    await expect(frac).toContainText("5")

    // Switching demos keeps the visitor's draft: Algebra, then back to Pizza.
    await demo.getByRole("tab", { name: "Algebra" }).first().click()
    await expect(demo.getByRole("tab", { name: "Algebra" }).first()).toHaveAttribute("aria-selected", "true")
    await demo.getByRole("tab", { name: "Pizza" }).first().click()
    await expect(notebook.locator(".np-answer-value")).toHaveText(["48", "9.6", "87", "17.4"])
    await expect(notebook.locator("p").nth(1)).toContainText("pizzas = 6")

    await demo.getByRole("button", { name: "Reset", exact: true }).click()
    await expect(notebook.locator(".np-answer-value")).toHaveText(["24", "4.8", "43.5", "8.7"])
  })

  test("the ball toss demo answers live, edits exactly, plots, opens its work, and resets", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    // Ball toss is the primary default: no tab click required.
    await expect(demo.getByRole("tab", { name: "Ball toss" })).toHaveAttribute("aria-selected", "true")
    const notebook = demo.getByRole("textbox", { name: "Notebook" })
    await expect(notebook).toBeVisible()
    const answers = notebook.locator(".np-answer:not(.np-answer-error) .np-answer-value")
    await expect(answers.nth(0)).toHaveText("4.0816")
    await expect(answers.nth(1)).toHaveText("20.4082")
    // The notebook draws its own graph — the picture is the product, not a decoration.
    await expect(notebook.locator(".np-inline-plot")).toBeVisible()

    // Click the 20 on v's line and change it.
    const speed = notebook.locator("p").nth(3)
    const twenty = speed.locator("[data-np-num]:visible").first()
    await expect(twenty).toHaveText("20")
    // Clicking a number on an inactive line selects it, so typing replaces it.
    await twenty.click()
    await page.keyboard.type("30")
    await expect(answers.nth(0)).toHaveText("6.1224")
    await expect(answers.nth(1)).toHaveText("45.9184")

    // Open the answer: the expanded work carries the value just edited.
    await notebook.getByRole("button", { name: /Answer 6\.1224/ }).click()
    const work = notebook.locator(".np-work")
    await expect(work).toBeVisible()
    await expect(work).toContainText("30")

    // Drafts survive tab switches both ways.
    await demo.getByRole("tab", { name: "Algebra" }).click()
    await expect(demo.getByRole("tab", { name: "Algebra" })).toHaveAttribute("aria-selected", "true")
    await demo.getByRole("tab", { name: "Ball toss" }).click()
    await expect(answers.nth(0)).toHaveText("6.1224")
    await expect(notebook.locator("p").nth(3)).toContainText("v = 30")

    await demo.getByRole("button", { name: "Reset", exact: true }).click()
    await expect(answers.nth(0)).toHaveText("4.0816")
    await expect(notebook.locator("p").nth(3)).toContainText("v = 20")
  })

  test("the first drag changes a number while the static preview is still on screen", async ({ page }) => {
    // Defer idle callbacks before the page loads, so the walkthrough notebook
    // is guaranteed still static when the pointer goes down.
    await page.addInitScript(() => {
      ;(window as any).requestIdleCallback = () => 0
      ;(window as any).cancelIdleCallback = () => {}
    })
    await page.goto("/")
    const card = page.getByRole("group", { name: "Change anything" })
    const token = card.locator(".np-num").first()
    await token.scrollIntoViewIfNeeded()
    await expect(token).toHaveText("7")
    const box = await token.boundingBox()
    const x = box!.x + box!.width / 2
    const y = box!.y + box!.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 18, y, { steps: 5 })
    // The token itself scrubs before any editor exists.
    await expect(card.locator(".np-num").first()).toHaveText("10")
    await page.mouse.up()
    // One gesture only: the editor hydrates with r = 10 and the answers follow.
    const editor = card.locator(".np-paper[contenteditable]")
    await expect(editor).toBeVisible({ timeout: 15000 })
    await expect(editor).toContainText("r = 10")
    await expect(card.locator(".np-answer-value")).toHaveText(["314.1593", "62.8319"])
  })

  test("landing example tabs activate from the keyboard", async ({ page }) => {
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    const ball = demo.getByRole("tab", { name: "Ball toss" })
    const quick = demo.getByRole("tab", { name: "Pizza" })
    await ball.focus()
    await ball.press("ArrowRight")
    await expect(quick).toBeFocused()
    await expect(quick).toHaveAttribute("aria-selected", "true")
    await expect(demo.getByRole("tabpanel", { name: "Pizza" })).toBeVisible()
    await quick.press("Home")
    await expect(ball).toBeFocused()
    await expect(ball).toHaveAttribute("aria-selected", "true")
  })

  test("the algebra spark opens the live graph by keyboard and follows edits", async ({ page }) => {
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    await demo.getByRole("tab", { name: "Algebra" }).first().click()
    const spark = demo.getByRole("button", { name: "Open the graph of f" })
    await expect(spark).toBeVisible()
    // Keyboard activation: the spark is a real button.
    await spark.focus()
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("dialog", { name: "Graph of f" })
    await expect(dialog).toBeVisible()
    // The plotted curve itself, not a spark or control icon.
    const path = dialog
      .getByRole("img", { name: /Graph of f/ })
      .locator("path")
      .first()
    await expect(path).toBeVisible()
    const before = await path.getAttribute("d")
    expect(before).toBeTruthy()
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect(spark).toBeFocused()

    // Edit the function, reopen: the graph reflects the current definition.
    const editor = demo.locator(".np-paper[contenteditable]")
    await editor.evaluate((el) => {
      ;(el as any).editor.commands.setContent({
        type: "doc",
        content: ["# Solving & calculus", "f(x) = x + 1", "f(4) =>"].map((text) => ({
          type: "paragraph",
          content: [{ type: "text", text }],
        })),
      })
    })
    // The edit is only real once the new evaluation has landed.
    await expect(demo.getByRole("button", { name: /Answer 5/ })).toBeVisible()
    await expect(spark).toBeVisible()
    await spark.click()
    const reopened = page.getByRole("dialog", { name: "Graph of f" })
    await expect(reopened).toBeVisible()
    const replotted = reopened
      .getByRole("img", { name: /Graph of f/ })
      .locator("path")
      .first()
    await expect(replotted).toBeVisible()
    const after = await replotted.getAttribute("d")
    expect(after).toBeTruthy()
    expect(after).not.toBe(before)
    await page.keyboard.press("Escape")
    await expect(spark).toBeFocused()
  })

  test("a photo pasted into the live demo opens in MathPad and survives a reload", async ({ page }) => {
    await page.goto("/")
    const demo = page.getByRole("region", { name: "Interactive example" })
    await demo.getByRole("tab", { name: "Pizza" }).click()
    const notebook = demo.getByRole("textbox", { name: "Notebook" })
    await expect(notebook).toBeVisible()
    const png = readFileSync("e2e/fixtures/triangle.png").toString("base64")
    await notebook.evaluate((el, b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const file = new File([bytes], "photo.png", { type: "image/png" })
      const dt = new DataTransfer()
      dt.items.add(file)
      const event = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })
      ;(el.querySelector(".ProseMirror") ?? el).dispatchEvent(event)
    }, png)
    await expect(notebook.locator(".np-image img")).toBeVisible()

    await demo.getByRole("button", { name: /Keep this notebook/ }).click()
    await page.waitForURL(/\/app/)
    await expect(page.locator(".np-image img")).toBeVisible()
    await page.reload()
    await expect(page.locator(".np-paper")).toContainText("Pizza night")
    await expect(page.locator(".np-image img")).toBeVisible()
  })
})

test("notebook tools keep the title visible and return keyboard focus", async ({ page }) => {
  await page.goto("/app")
  const title = page.locator("main > header h1")
  const examples = page.getByRole("button", { name: "Examples", exact: true })
  await expect(title.locator("[data-notebook-title]")).toHaveText("Welcome to MathPad")

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await examples.press("Enter")
    const tab = page.getByRole("tab", { name: "Examples", selected: true })
    await expect(tab).toBeFocused()
    expect(await title.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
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
    // A missing name is one click away from defined: `mass = 1` lands above, its 1 selected.
    await line(page, 0).getByRole("button", { name: "Define mass" }).click()
    await expect(line(page, 0)).toContainText("mass = 1")
    await page.keyboard.type("5")
    await expect(line(page, 1).locator(".np-answer-value")).toHaveText("10")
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
    const firstStep = work.locator("math").first()
    await expect(firstStep).toBeVisible()
    await expect(firstStep).toContainText("price")
    await expect(firstStep).toContainText("qty")
    const substituted = work.locator("math").nth(1)
    await expect(substituted).toContainText("12.50")
    await expect(substituted).toContainText("4")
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
    await expect(page.locator(".np-work")).toContainText(/6\s*×\s*7/)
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
    const qtyNow = page
      .locator(".np-paper > p")
      .filter({ hasText: /qty = \d/ })
      .first()
      .locator("[data-np-num]:visible")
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

test("answers open from the keyboard and Values copies the full list", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.insertText("series = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] =>")
  const answer = page.getByRole("button", { name: /^Answer / })
  await expect(answer).toBeVisible()
  expect(await answer.evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none")
  await answer.press("Enter")
  await expect(answer).toHaveAttribute("aria-expanded", "true")
  await page.getByRole("button", { name: "Values", exact: true }).click()
  await page.getByRole("button", { name: "Copy series", exact: true }).press("Enter")
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]")
})

test.describe("sharing", () => {
  test("a damaged share link is explained and stays available until dismissed", async ({ page }) => {
    await page.goto("/app?source=test#nb=broken")
    const alert = page.getByRole("alert").filter({ hasText: "Couldn’t open this share link." })
    await expect(alert).toBeVisible()
    await expect(page).toHaveURL(/\?source=test#nb=broken$/)
    await expect(page.locator(".np-paper")).toContainText("Welcome to MathPad")
    await page.reload()
    await expect(alert).toBeVisible()
    await page.getByRole("button", { name: "Dismiss", exact: true }).click()
    await expect(alert).toHaveCount(0)
    await expect(page).toHaveURL(/\?source=test$/)

    await page.evaluate(() => {
      location.hash = "nb="
    })
    await expect(alert).toBeVisible()
    await expect(page.locator(".np-paper")).toContainText("Welcome to MathPad")
  })

  test("a share link followed right after dismissing is still opened", async ({ page }) => {
    await page.goto("/app#nb=broken")
    const alert = page.getByRole("alert").filter({ hasText: "Couldn’t open this share link." })
    await expect(alert).toBeVisible()
    // Dismiss and follow a compressed link in one task: Next rewrites the URL
    // while the link is still decompressing, which used to drop it.
    await page.getByRole("button", { name: "Dismiss", exact: true }).evaluate(async (button: HTMLElement) => {
      const json = new TextEncoder().encode(
        JSON.stringify({ t: "Relay race", x: "# Relay race\nlap = 4 * 100", d: "." }),
      )
      const deflated = await new Response(
        new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw")),
      ).bytes()
      const base64 = btoa(String.fromCharCode(...deflated))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "")
      button.click()
      location.hash = `nb=1${base64}`
    })
    await expect(page.getByText("“Relay race” was added to your notebooks")).toBeVisible()
    await expect(page.locator(".np-paper")).toContainText("lap = 4 * 100")
    await expect(alert).toHaveCount(0)
  })

  test("a share link gives a classmate their own copy", async ({ page, browser }) => {
    await blankNotebook(page)
    await page.keyboard.type("# Shared homework")
    await page.keyboard.press("Enter")
    await page.keyboard.type("answer = 6 * 7 =>")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Share & export", exact: true }).click()
    await page.getByRole("menuitem", { name: "Share a copy" }).click()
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
    await page.getByRole("button", { name: "Examples", exact: true }).click()
    await page.getByLabel("What would you like to calculate?").fill("average")
    await page.getByRole("button", { name: /Average.*add to notebook/ }).click()
    await expect(page.locator(".np-paper")).toContainText("data = [4; 8; 15; 16; 23; 42]")
    await expect(page.locator(".np-paper > p", { hasText: "mean(data)" }).locator(".np-answer-value")).toHaveText("18")
    await page.getByRole("button", { name: "Close panel", exact: true }).click()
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

test("cold preview click on the denominator selects exactly that digit", async ({ page }) => {
  // Freeze the idle handoff: the preview is still static when the click lands.
  await page.addInitScript(() => {
    ;(window as any).requestIdleCallback = () => 0
    ;(window as any).cancelIdleCallback = () => {}
  })
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  await demo.getByRole("tab", { name: "Physics" }).click()
  const sheet = demo.locator(".np-paper:visible")
  await expect(sheet).toBeVisible()
  await expect(sheet).not.toHaveAttribute("contenteditable", /.*/)
  // The denominator 2 of the peak line — distinct from the exponent 2 above it.
  const peakLine = sheet.locator("p").filter({ hasText: "peak" })
  const denominator = peakLine.locator("mfrac > :nth-child(2) .np-num").first()
  await expect(denominator).toHaveText("2")
  await denominator.click()
  // The live editor takes over with exactly that digit selected — the second
  // 2 in the source, never the first.
  const live = demo.locator(".np-paper[contenteditable]")
  await expect(live).toBeVisible({ timeout: 15000 })
  const selected = await page.evaluate(() => {
    const ed = document.querySelector(".np-app-window .np-paper[contenteditable]") as any
    const state = ed.editor.state
    return {
      text: state.doc.textBetween(state.selection.from, state.selection.to),
      offset: state.selection.$from.parentOffset,
      line: state.doc
        .textBetween(0, state.doc.content.size, "\n", "\n")
        .split("\n")
        .find((l: string) => l.startsWith("peak")),
    }
  })
  expect(selected.text).toBe("2")
  expect(selected.offset).toBe(selected.line!.lastIndexOf("2"))
  await page.keyboard.type("3")
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ed = document.querySelector(".np-app-window .np-paper[contenteditable]") as any
        return ed.editor.state.doc.textBetween(0, ed.editor.state.doc.content.size, "\n", "\n")
      }),
    )
    .toContain("peak = (v0 * sin(theta))^2 / (3 * g) =>")
})

test("cold preview click on theta lands on a spelling edge", async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).requestIdleCallback = () => 0
    ;(window as any).cancelIdleCallback = () => {}
  })
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  await demo.getByRole("tab", { name: "Physics" }).click()
  const sheet = demo.locator(".np-paper:visible")
  await expect(sheet).toBeVisible()
  await expect(sheet).not.toHaveAttribute("contenteditable", /.*/)
  // θ inside sin(theta) on the peak line, clicked right of center.
  const peakLine = sheet.locator("p").filter({ hasText: "peak" })
  const theta = peakLine.locator("mi").filter({ hasText: "θ" }).first()
  await expect(theta).toBeVisible()
  const box = await theta.boundingBox()
  await page.mouse.click(box!.x + box!.width * 0.8, box!.y + box!.height / 2)
  const live = demo.locator(".np-paper[contenteditable]")
  await expect(live).toBeVisible({ timeout: 15000 })
  const landed = await page.evaluate(() => {
    const ed = document.querySelector(".np-app-window .np-paper[contenteditable]") as any
    const state = ed.editor.state
    const line = state.doc
      .textBetween(0, state.doc.content.size, "\n", "\n")
      .split("\n")
      .find((l: string) => l.startsWith("peak"))!
    return { offset: state.selection.$from.parentOffset, start: line.indexOf("theta"), end: line.indexOf("theta") + 5 }
  })
  // Right of center: the far edge of the spelling — never inside it.
  expect(landed.offset).toBe(landed.end)
})

test("landing export preview leaves the clipboard alone and keeps action labels intact", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => {
    window.print = () => {
      document.body.dataset.printed = "true"
    }
  })
  await page.goto("/")
  const group = page.getByRole("group", { name: "Export options" })
  const copyAnswers = group.getByRole("button", { name: "Copy with answers", exact: true })
  await copyAnswers.hover()
  await expect(page.getByText("Notes · Slack", { exact: true })).toBeVisible()
  await copyAnswers.click()
  await expect(page.getByRole("status").filter({ hasText: "Answers copied" })).toBeVisible()
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  expect(await clipboard()).toBe("r = 5\narea = pi * r^2 => ≈ 78.5398")

  const printWork = group.getByRole("button", { name: "Preview printed work" })
  await printWork.hover()
  await expect(page.getByText("Print preview", { exact: true })).toBeVisible()
  await printWork.click()
  await expect(printWork).toHaveAttribute("aria-expanded", "true")
  await page.getByRole("button", { name: "Hide work", exact: true }).click()
  await expect(printWork).toHaveAttribute("aria-expanded", "false")
  expect(await clipboard()).toBe("r = 5\narea = pi * r^2 => ≈ 78.5398")
  await expect(page.locator("body")).not.toHaveAttribute("data-printed")

  const downloadTex = group.getByRole("button", { name: "Download as LaTeX (.tex)", exact: true })
  const [download] = await Promise.all([page.waitForEvent("download"), downloadTex.click()])
  expect(download.suggestedFilename()).toBe("circle-area.tex")
  await expect(page.getByRole("status").filter({ hasText: "Download started" })).toBeVisible()
  await expect(downloadTex).toBeVisible()
  const label = downloadTex.getByText("Download as LaTeX (.tex)")
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test("landing export offers the full selected text when copying fails and returns keyboard focus", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new DOMException("Denied", "NotAllowedError")
        },
      },
    })
  })
  await page.goto("/")
  const group = page.getByRole("group", { name: "Export options" })
  const answers = group.getByRole("button", { name: "Copy with answers" })
  const latex = group.getByRole("button", { name: "Copy notebook as LaTeX" })
  const dialog = page.getByRole("dialog", { name: "Copy manually" })
  const field = dialog.getByRole("textbox", { name: "Text to copy" })
  await answers.press("ArrowDown")
  await expect(latex).toBeFocused()
  await latex.press("Enter")
  await expect(field).toBeFocused()
  const selectedText = () =>
    field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))
  expect(await selectedText()).toBe(
    "\\begin{align*}\nr &= 5 \\\\\n\\mathrm{area} &= \\pi \\times r^{2} \\approx 78.5398\n\\end{align*}",
  )
  await expect(page.getByText("LaTeX copied")).not.toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).not.toBeVisible()
  await expect(latex).toBeFocused()
  await page.keyboard.press("Escape")
  const trigger = page.getByRole("button", { name: "Open export menu" })
  await expect(trigger).toBeFocused()
  await expect(group).not.toBeVisible()
  await trigger.press("Enter")
  await expect(answers).toBeFocused()
  await answers.press("Enter")
  await expect(field).toBeFocused()
  expect(await selectedText()).toBe("r = 5\narea = pi * r^2 => ≈ 78.5398")
  await dialog.getByRole("button", { name: "Close" }).click()
  await expect(answers).toBeFocused()
})

test("custom calls and matrix rows survive rendering, a decimal switch, and reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await blankNotebook(page)
  const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
  for (const text of ["average(x) = x + 10", "average(2) =>", "2 | average =>", "det([1, 2; 3, 4]) =>"]) {
    await page.keyboard.insertText(text)
    await page.keyboard.press("Enter")
  }
  const answers = notebook.locator(".np-answer-value")
  await expect(answers).toHaveText(["12", "12", "−2"])
  await expect(notebook.locator("p").nth(1).locator("math").first()).toContainText("average")
  await page.getByRole("button", { name: /decimal mark/ }).click()
  await page.getByRole("menuitemradio", { name: /Comma/ }).click()
  await expect(answers).toHaveText(["12", "12", "−2"])
  await page.reload()
  await expect(answers).toHaveText(["12", "12", "−2"])
})
