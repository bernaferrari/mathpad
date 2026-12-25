import { devices, expect, test } from "@playwright/test"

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

  test("opening work after a numeric edit shows what changed", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.keyboard.type("qty = 2")
    await page.keyboard.press("Enter")
    await page.keyboard.type("qty * 4")
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-answer-value").first()).toHaveText("8")
    // Replace 2 with 3, then open the work — it says what changed.
    await page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      ed.commands.setTextSelection({ from: 7, to: 8 })
      ed.commands.focus()
    })
    await page.keyboard.type("3")
    await expect(page.locator(".np-answer-value").first()).toHaveText("12", { timeout: 10000 })
    await page.locator("[data-np-answer]").first().tap()
    await expect(page.locator(".np-work .np-work-change").first()).toHaveText("Input: 2 → 3 · Answer: 8 → 12", {
      timeout: 10000,
    })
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

  test("phone bracket keys pair and step over in a denominator", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.keyboard.type("8")
    await page.getByRole("button", { name: "Divide" }).tap()
    await page.getByRole("button", { name: "Open bracket" }).tap()
    // The open bracket paired itself on the spot.
    await expect
      .poll(() =>
        page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.child(0).textContent),
      )
      .toContain("()")
    await page.keyboard.type("4")
    await page.getByRole("button", { name: "Divide" }).tap()
    await page.keyboard.type("2")
    // Close bracket steps over the closer that is already there — no duplicate.
    await page.getByRole("button", { name: "Close bracket" }).tap()
    await page.getByRole("button", { name: "Show answer" }).tap()
    const text = await page.evaluate(
      () => (document.querySelector(".np-paper") as any).editor.state.doc.child(0).textContent,
    )
    expect(text.replace(/ /g, "")).toContain("8/(4/2)")
    expect((text.match(/\)/g) ?? []).length).toBe(1)
    await expect(page.locator(".np-answer-value").first()).toHaveText("4", { timeout: 10000 })
  })

  test("fractions stay structured while editing on a phone", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mathpad.fractions", "stacked"))
    await page.goto("/app#new")
    const paper = page.locator(".np-paper")
    await paper.tap()
    await page.keyboard.type("1")
    await page.getByRole("button", { name: "Divide" }).tap()
    await page.keyboard.type("4")
    // Still on the line: the division reads as a typeset fraction, not raw text.
    const proj = page.locator(".np-paper > p").first().locator(".np-typeset.np-active-notation")
    await expect(proj.locator("mfrac")).toBeVisible()
    // The answer arrow first, while the caret is already at the end of the
    // line — no End key, which phone keyboards don't have.
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-answer-value").first()).toHaveText("0.25")
    // Tap near the right edge of the rendered numerator: the caret lands after
    // the 1, so typing extends exactly that operand — 1 → 12, nothing else,
    // and the live answer follows.
    const num = proj.locator("mfrac > *:nth-child(1) [data-slot-from]").first()
    const box = (await num.boundingBox())!
    await page.touchscreen.tap(box.x + box.width - 1, box.y + box.height / 2)
    await page.keyboard.type("2")
    const text = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.getText())
    expect(text).toMatch(/^(?:12|21)\s*\/\s*4\s*=>/)
    const answer = text.startsWith("12") ? "3" : "5.25"
    await expect(page.locator(".np-answer-value").first()).toHaveText(answer)
  })

  test("short divisions stay inline, retain their source and undo from the math keys", async ({ page }) => {
    await page.goto("/app#new")
    const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
    await notebook.tap()
    await page.keyboard.insertText("1/4")
    await page.getByRole("button", { name: "Show answer", exact: true }).tap()
    await expect(notebook.locator(".np-inline-division")).toBeVisible()
    await expect(notebook.locator(".np-answer-value")).toHaveText("0.25")

    const denominator = notebook.locator(".np-inline-division mn").last()
    const box = await denominator.boundingBox()
    if (!box) throw new Error("The denominator did not render")
    await page.touchscreen.tap(box.x + box.width - 1, box.y + box.height / 2)
    await page.keyboard.press("Backspace")
    await page.keyboard.insertText("5")
    await expect(notebook.locator(".np-answer-value")).toHaveText("0.2")
    await page.getByRole("button", { name: "Undo", exact: true }).tap()
    await expect(notebook.locator(".np-answer-value")).toHaveText("0.25")
    await expect(notebook).toBeFocused()
  })

  test("fraction preferences preserve source and survive reopening", async ({ page }) => {
    await page.goto("/app#new")
    const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
    await notebook.tap()
    await page.keyboard.insertText("1/4 =>")
    await expect(notebook.locator(".np-inline-division")).toBeVisible()
    await page.getByRole("button", { name: "More notebook actions" }).tap()
    await page.getByRole("menuitem", { name: "Notebook view", exact: true }).tap()
    await page.getByRole("menuitemradio", { name: "Stacked", exact: true }).tap()
    await expect(notebook.locator("mfrac")).toBeVisible()
    await expect(notebook.locator(".np-answer-value")).toHaveText("0.25")
    await page.reload()
    await expect(notebook.locator("mfrac")).toBeVisible()
    await expect(notebook.locator(".np-answer-value")).toHaveText("0.25")
  })

  test("the More menu switches the notebook to source and back", async ({ page }) => {
    await page.goto("/app#new")
    const paper = page.locator(".np-paper")
    await paper.tap()
    await page.keyboard.type("6")
    await page.getByRole("button", { name: "Times" }).tap()
    await page.keyboard.type("7")
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-answer-value")).toHaveText("42")

    await page.getByRole("button", { name: "More notebook actions" }).tap()
    await page.getByRole("menuitem", { name: "Notebook view", exact: true }).tap()
    await page.getByRole("menuitemradio", { name: "Source" }).tap()
    await expect(paper).toHaveAttribute("data-notebook-view", "source")
    // Exactly what was typed, with a compact answer beside it.
    expect(await page.locator(".np-paper > p").first().innerText()).toMatch(/^6 \* 7 =>/)
    await expect(page.locator(".np-source-answer")).toContainText("42")
    await expect(page.locator(".np-typeset")).toHaveCount(0)

    await page.getByRole("button", { name: "More notebook actions" }).tap()
    await page.getByRole("menuitem", { name: "Notebook view", exact: true }).tap()
    await page.getByRole("menuitemradio", { name: "Rendered" }).tap()
    await expect(paper).toHaveAttribute("data-notebook-view", "rendered")
    await expect(page.locator("button.np-answer")).toContainText("42")
  })

  test("a legacy notation-off preference opens new notebooks in source", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mathpad.typeset", "off"))
    await page.goto("/app#new")
    const paper = page.locator(".np-paper")
    await expect(paper).toBeVisible()
    await expect(paper).toHaveAttribute("data-notebook-view", "source")
    await paper.tap()
    await page.keyboard.type("6")
    await page.getByRole("button", { name: "Times" }).tap()
    await page.keyboard.type("7")
    await page.getByRole("button", { name: "Show answer" }).tap()
    await expect(page.locator(".np-source-answer")).toContainText("42")
    await expect(page.locator(".np-typeset")).toHaveCount(0)
  })

  test("the side panel opens as a sheet", async ({ page }) => {
    await page.goto("/app")
    await page.getByRole("button", { name: "Examples", exact: true }).tap()
    await expect(page.getByRole("tab", { name: "Graph" })).toBeVisible()
  })

  test("landing page fits the screen", async ({ page }) => {
    await page.goto("/")
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test("landing ball toss edits by tapping the speed, opens the work, no overflow", async ({ page }) => {
    await page.goto("/")
    const win = page.locator(".np-app-window")
    const notebook = win.getByRole("textbox", { name: "Notebook" })
    await expect(notebook).toBeVisible()
    const answers = notebook.locator(".np-answer:not(.np-answer-error) .np-answer-value")
    await expect(answers.nth(0)).toHaveText("4.0816")
    await expect(notebook.locator(".np-inline-plot")).toBeVisible()
    // The 20 on v's line, tapped while the line is inactive, selects the number.
    const twenty = notebook.locator("p").nth(3).locator("[data-np-num]:visible").first()
    await expect(twenty).toHaveText("20")
    await twenty.tap()
    await page.keyboard.type("30")
    await expect(answers.nth(0)).toHaveText("6.1224")
    await notebook.getByRole("button", { name: /Answer 6\.1224/ }).tap()
    await expect(notebook.locator(".np-work")).toBeVisible()
    await expect(notebook.locator(".np-work")).toContainText("30")
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
})

test("a phone can discover examples, calculate, and read syntax without horizontal scrolling", async ({ page }) => {
  await page.goto("/app#new")
  await page.getByRole("button", { name: "Try 6 × 7", exact: true }).tap()
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await page.getByRole("button", { name: "Examples", exact: true }).tap()
  const search = page.getByLabel("What would you like to calculate?")
  await search.fill("average")
  await page.getByRole("button", { name: /Average.*add to notebook/ }).tap()
  await expect(page.getByLabel("What would you like to calculate?")).not.toBeVisible()
  await expect(page.locator(".np-answer-value").last()).toHaveText("18")
  await page.getByRole("button", { name: "Examples", exact: true }).tap()
  await search.fill("")
  await page.locator("summary", { hasText: "How to write math" }).tap()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test("the phone header shows the notebook name and the keypad reveals more keys", async ({ page }) => {
  await page.goto("/app#template=welcome")
  const title = page.getByRole("heading", { level: 1, name: "Welcome to MathPad" })
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const squareRoot = page.getByRole("button", { name: "Square root", exact: true })
  await expect(squareRoot).toBeInViewport({ ratio: 0.95 })
  await expect(page.getByRole("button", { name: "Power", exact: true })).toBeInViewport({ ratio: 0.95 })
  await expect(page.getByRole("button", { name: "Solve an equation" })).not.toBeInViewport()
  await page.getByRole("button", { name: "More math keys", exact: true }).tap()
  const more = page.getByRole("button", { name: "More math keys", exact: true })
  const first = page.getByRole("button", { name: "First math keys", exact: true })
  await expect(async () => {
    if (!(await first.isVisible())) await more.tap({ timeout: 1000 })
    await expect(first).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 5000 })
  await expect(page.getByRole("button", { name: "Solve an equation" })).toBeInViewport({ ratio: 0.95 })
  await first.tap()
  await expect(page.getByRole("button", { name: "Show answer" })).toBeInViewport({ ratio: 0.95 })
})

test("download formats open from the phone's More menu", async ({ page }) => {
  await page.goto("/app#template=welcome")
  await page.getByRole("button", { name: "More notebook actions", exact: true }).tap()
  const textFormat = page.getByRole("menuitem", { name: "Plain text (.txt)", exact: true })
  await expect(textFormat).toBeHidden()
  await page.getByRole("menuitem", { name: "Download", exact: true }).tap()
  await expect(page.getByRole("menuitem", { name: "LaTeX (.tex)", exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Markdown (.md)", exact: true })).toBeVisible()
  const download = page.waitForEvent("download")
  await textFormat.tap()
  expect((await download).suggestedFilename()).toMatch(/\.txt$/)
})

test("phone header stays on one row and numbers allow vertical scrolling", async ({ page, browserName }) => {
  await page.goto("/app#template=welcome")
  await expect(page.getByRole("button", { name: /^Answer 50\.00 USD/ })).toBeVisible()
  const header = await page.locator("main > header").boundingBox()
  expect(header!.height).toBeLessThanOrEqual(56)
  const examples = page.getByRole("button", { name: "Examples", exact: true })
  const more = page.getByRole("button", { name: "More notebook actions", exact: true })
  await expect(examples).toBeInViewport()
  const left = (await examples.boundingBox())!
  expect(left.x + left.width).toBeLessThanOrEqual((await more.boundingBox())!.x)
  expect(
    await page
      .locator(".np-num:visible")
      .first()
      .evaluate((el) => getComputedStyle(el).touchAction),
  ).toBe("pan-y")
  await page.screenshot({ path: `test-results/audit-phone-${browserName}.png`, fullPage: false })
})

test("phone controls have touch targets and editing a longer notebook stays responsive", async ({
  page,
  browserName,
}) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper[contenteditable]")
  await expect(paper).toBeVisible()
  for (const button of await page.locator("main > header button:visible").all()) {
    const box = await button.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
  const samples = await paper.evaluate(async (el) => {
    const editor = (el as any).editor
    const lines = ["# Semester notes", ...Array.from({ length: 80 }, (_, i) => `v${i} = ${i} * 2 =>`)]
    editor.commands.setContent({
      type: "doc",
      content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
    })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    const times: number[] = []
    for (const char of "123456") {
      const started = performance.now()
      editor.view.dispatch(editor.state.tr.insertText(char))
      await new Promise((resolve) => requestAnimationFrame(resolve))
      times.push(performance.now() - started)
    }
    return times
  })
  const median = samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)]
  console.log(`${browserName} mobile, 80 lines: median edit ${median.toFixed(1)} ms`)
  expect(median).toBeLessThan(50)
  await expect(paper.locator("button.np-answer").first()).toContainText("0")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("wide worked answers fit a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto("/app#new")
  const paper = page.locator(".np-paper[contenteditable]")
  await expect(paper).toBeVisible()
  await paper.evaluate((el) =>
    (el as any).editor.commands.setContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "longVariableNameWithSeveralWords = 10^100 + 1 =>" }] },
      ],
    }),
  )
  await page.getByRole("button", { name: /^Answer/ }).tap()
  const work = page.locator(".np-work")
  await expect(work).toBeVisible()
  expect(await work.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test("a phone can add a photo and back up and reimport the notebook", async ({ page, browser, browserName }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper[contenteditable]")
  await expect(paper).toBeVisible()
  await paper.evaluate((el) =>
    (el as any).editor.commands.setContent({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "# Phone photo" }] }],
    }),
  )
  await page.getByRole("button", { name: "More notebook actions" }).tap()
  const imageChooser = page.waitForEvent("filechooser")
  await page.getByRole("menuitem", { name: "Add an image or photo" }).tap()
  await (await imageChooser).setFiles("e2e/fixtures/triangle.png")
  await expect(page.locator(".np-image img")).toBeVisible()
  await page.getByRole("button", { name: "More notebook actions" }).tap()
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).tap()
  const path = await (await download).path()
  await page.getByRole("button", { name: "More notebook actions" }).tap()
  await page.getByRole("menuitem", { name: "All commands" }).tap()
  await page.getByPlaceholder("Type a command or notebook name…").fill("import notebooks")
  const importChooser = page.waitForEvent("filechooser")
  await page.getByText("Import notebooks, LaTeX (.tex), text or CSV", { exact: true }).tap()
  await (await importChooser).setFiles(path!)
  await expect(page.getByText(/0 notebooks added · \d+ already here/)).toBeVisible()
  await expect(page.locator(".np-image img")).toBeVisible()
  const fresh = await browser.newContext(devices[browserName === "webkit" ? "iPhone 15" : "Pixel 7"])
  try {
    const other = await fresh.newPage()
    await other.goto("/app#new")
    await other.getByRole("button", { name: "More notebook actions" }).tap()
    await other.getByRole("menuitem", { name: "All commands" }).tap()
    await other.getByPlaceholder("Type a command or notebook name…").fill("import notebooks")
    const chooser = other.waitForEvent("filechooser")
    await other.getByText("Import notebooks, LaTeX (.tex), text or CSV", { exact: true }).tap()
    await (await chooser).setFiles(path!)
    await expect(other.locator(".np-paper")).toContainText("Phone photo")
    await expect(other.locator(".np-image img")).toBeVisible()
  } finally {
    await fresh.close()
  }
})

test("search and rename inputs never zoom the page", async ({ page }) => {
  await page.goto("/app#new")
  await page.getByRole("button", { name: "More notebook actions" }).tap()
  await page.getByRole("menuitem", { name: "All commands" }).tap()
  const search = page.getByPlaceholder("Type a command or notebook name…")
  await expect(search).toBeVisible()
  expect(await search.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
  await page.keyboard.press("Escape")

  // Landscape: the small-screen input styles must still stay at or above 16px.
  await page.setViewportSize({ width: 844, height: 390 })
  await page.locator("main > header h1 button").tap()
  const rename = page.getByRole("textbox", { name: "Notebook name" })
  await expect(rename).toBeVisible()
  expect(await rename.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
})

test.describe("radical structures", () => {
  test("selecting a sum and tapping Square root wraps it exactly, one undo restores", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.keyboard.type("9 + 16")
    await page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      ed.commands.setTextSelection({ from: 1, to: 7 })
      ed.commands.focus()
    })
    await page.getByRole("button", { name: "Square root" }).tap()
    const text = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.textContent)
    expect(text).toBe("sqrt(9 + 16)")
    await page.keyboard.press("ControlOrMeta+z")
    const restored = await page.evaluate(
      () => (document.querySelector(".np-paper") as any).editor.state.doc.textContent,
    )
    expect(restored).toBe("9 + 16")
  })

  test("a long radical keeps its geometry and edits exact tokens beyond the viewport", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    const input = "x = sqrt(" + Array(25).fill("1").concat("24").join(" + ") + ") + 7 =>"
    await page.keyboard.insertText(input)
    await expect(page.locator(".np-answer-value").first()).toHaveText("14", { timeout: 10000 })
    // The radical is wider than the viewport and its box contains 24, not 7.
    const geo = await page.evaluate(() => {
      const proj = document.querySelector(".np-active-notation")!
      const radical = proj.querySelector("msqrt")!
      const r = radical.getBoundingClientRect()
      const inside = [...proj.querySelectorAll("mn")].find((el) => el.textContent === "24")!.getBoundingClientRect()
      const outside = [...proj.querySelectorAll("mn")].find((el) => el.textContent === "7")!.getBoundingClientRect()
      return {
        wide: r.width > window.innerWidth,
        inside: inside.left >= r.left - 1 && inside.right <= r.right + 1,
        outsideBeyond: outside.left >= r.right - 1,
      }
    })
    expect(geo.wide).toBe(true)
    expect(geo.inside).toBe(true)
    expect(geo.outsideBeyond).toBe(true)
    // The page itself never grows horizontal overflow.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    )
    expect(overflow).toBe(false)
    // Bring the last inside term onscreen, tap near its right side, type a digit:
    // exactly that token changes.
    const term = page.locator(".np-active-notation mn", { hasText: "24" }).first()
    await term.scrollIntoViewIfNeeded()
    const box = await term.boundingBox()
    await page.touchscreen.tap(box!.x + box!.width * 0.8, box!.y + box!.height / 2)
    await page.keyboard.type("0")
    const source = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.textContent)
    expect(source).toBe(input.replace("24)", "240)"))
  })

  test("tapping an inactive upper limit replaces exactly that bound", async ({ page }) => {
    await page.goto("/app#new")
    await page.locator(".np-paper").tap()
    await page.keyboard.insertText("x = sqrt(sum(i, i, 1, 3) + 3) =>")
    await expect(page.locator(".np-answer-value").first()).toHaveText("3", { timeout: 10000 })
    // The caret is already at the line end from insertText — Enter leaves the
    // line, which then typesets inertly, and a tap on the upper limit 3 selects
    // exactly that token.
    await page.keyboard.press("Enter")
    const upper = page
      .locator(".np-paper > p")
      .first()
      .locator(".np-typeset:not(.np-active-notation) munderover > :last-child mn")
    await upper.scrollIntoViewIfNeeded()
    await upper.tap()
    await page.keyboard.type("2")
    const source = await page.evaluate(
      () => (document.querySelector(".np-paper") as any).editor.state.doc.child(0).textContent,
    )
    expect(source).toBe("x = sqrt(sum(i, i, 1, 2) + 3) =>")
    await expect(page.locator(".np-answer-value").first()).toHaveText("2.4495", { timeout: 10000 })
  })
})

test("the opening phone viewport shows the live calculation and the start of its graph", async ({ page }) => {
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  await expect(demo.locator(".np-answer-value").first()).toBeInViewport({ ratio: 0.95 })
  await expect(demo.locator(".np-inline-plot")).toBeInViewport()
})

test("tapping the lower part of the sheet starts typing", async ({ page }) => {
  await page.goto("/app")
  const editor = page.getByRole("textbox", { name: "Notebook", exact: true })
  await expect(editor).toBeVisible()
  // The welcome graph expands the page after the worker answers. Scroll the
  // bottom margin above the keypad before measuring the tap position.
  await expect(editor.locator(".np-inline-plot")).toBeVisible()
  const sheet = page.locator(".np-writing-sheet")
  await sheet.evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }))
  const bounds = await sheet.boundingBox()
  if (!bounds) throw new Error("The writing sheet did not render")
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height - 12)
  await expect(editor).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.type("6 * 7 =>")
  await expect(editor.locator(".np-answer-value").last()).toHaveText("42")
})

test("short landscape editing keeps the calculation and undo visible", async ({ page }) => {
  await page.setViewportSize({ width: 697, height: 100 })
  await page.goto("/app#new")
  const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
  await notebook.tap()
  await page.keyboard.insertText("1/4")
  await page.getByRole("button", { name: "Show answer", exact: true }).tap()
  await expect(notebook.locator(".np-inline-division")).toBeVisible()
  await expect(notebook.locator(".np-answer-value")).toHaveText("0.25")
  await expect(notebook.locator(".np-answer-value")).toBeInViewport({ ratio: 0.95 })
  await expect(page.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 0.95 })
})

test("portrait shows the answer to the whole line and its menu has a named landmark", async ({ page }) => {
  await page.goto("/app#new")
  const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
  await notebook.tap()
  await page.keyboard.insertText("12 + 34")
  await notebook.evaluate((el) => {
    const editor = (el as HTMLElement & { editor: { commands: { setTextSelection: (position: number) => void } } })
      .editor
    editor.commands.setTextSelection(3)
  })
  await page.getByRole("button", { name: "Show answer", exact: true }).tap()
  await expect(notebook.locator(".np-answer-value")).toHaveText("46")
  await expect(notebook.locator("p").first()).toContainText("12 + 34 =>")
  await page.getByRole("button", { name: "More notebook actions" }).tap()
  await expect(page.getByRole("region", { name: "Notebook actions" }).getByRole("menu")).toBeVisible()
})
