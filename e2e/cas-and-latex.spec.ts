import { expect, test, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}

async function pasteText(page: Page, text: string) {
  await page.evaluate((t) => {
    const dt = new DataTransfer()
    dt.setData("text/plain", t)
    const event = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })
    document.querySelector(".np-paper .ProseMirror, .ProseMirror")!.dispatchEvent(event)
  }, text)
}

test("pasting LaTeX converts it, evaluates, and Keep raw restores the original", async ({ page }) => {
  await blankNotebook(page)
  await pasteText(page, "\\int_0^1 x^2\\,dx")
  const editor = page.locator(".np-paper")
  await expect(editor).toContainText("integrate(x^2, x, 0, 1)")
  await expect(page.locator("[data-sonner-toast]").last()).toContainText("Converted pasted LaTeX")
  await page.keyboard.type(" =>")
  await expect(page.locator(".np-answer-value").first()).toBeVisible()
  await expect(page.locator(".np-answer-value").first()).toContainText(/0\.333|1\/3|0\.3/)
})

test("pasted LaTeX evaluates with its percent and factorial intact", async ({ page }) => {
  await blankNotebook(page)
  await pasteText(page, String.raw`\frac{50\%}{2}`)
  await page.keyboard.type(" =>")
  await page.keyboard.press("Enter")
  await pasteText(page, String.raw`\sqrt{9}+4!`)
  await page.keyboard.type(" =>")
  await page.keyboard.press("Enter")
  await expect(page.locator(".np-answer-value")).toHaveText(["0.25", "27"])
})

test("Keep raw restores the original pasted LaTeX", async ({ page }) => {
  await blankNotebook(page)
  await pasteText(page, "\\int_0^1 x^2\\,dx")
  const editor = page.locator(".np-paper")
  await expect(editor).toContainText("integrate(x^2, x, 0, 1)")
  await page.getByRole("button", { name: "Keep raw" }).click()
  await expect(editor).toContainText("\\int_0^1 x^2\\,dx")
})

test("single-line LaTeX paste stays inline", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("y = ")
  await pasteText(page, "\\frac{a+b}{2}")
  const lines = page.locator(".np-paper > p")
  await expect(lines).toHaveCount(1)
  await expect(lines.first()).toContainText("y = (a + b) / 2")
})

test("decimal cancellation and limits keep their meaning in the notebook", async ({ page }) => {
  await blankNotebook(page)
  await pasteText(
    page,
    [
      'solve("0.1*x + 0.2*x = 0.3*x + 1") =>',
      "limit(2*sin(x)/x, x, infinity) =>",
      "limit(cos(x/1e20), x, infinity) =>",
      "limit((x^3-x^3+x)/x, x, infinity) =>",
    ].join("\n"),
  )
  const rows = page.locator(".np-paper > p")
  await expect(rows.nth(0)).toContainText(/no solution/i)
  await expect(rows.nth(1).locator(".np-answer-value")).toHaveText("0")
  await expect(rows.nth(2).locator(".np-answer-error")).toBeVisible()
  await expect(rows.nth(3).locator(".np-answer-value")).toHaveText("1")
})

test("symbolic calculus answers and step-by-step work cards", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("deriv(sin(3x), x) =>")
  // Symbolic answers are typeset; their label keeps the text form.
  await expect(page.locator("[data-np-answer]").first()).toHaveAttribute("aria-label", /3cos\(3x\)/, { timeout: 15000 })
  // unfold the work
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toContainText("Chain rule")

  await page.keyboard.press("Enter")
  await page.keyboard.type("limit(sin(x)/x, x, 0) =>")
  await expect(page.locator(".np-answer-value").nth(1)).toContainText("1", { timeout: 15000 })
  await page.locator("[data-np-answer]").nth(1).click()
  await expect(page.locator(".np-work").nth(1)).toContainText("L'Hôpital")

  await page.keyboard.press("Enter")
  await page.keyboard.type("taylor(sin(x), x, 0, 5) =>")
  await expect(page.locator("[data-np-answer]").nth(2)).toHaveAttribute("aria-label", /x - x\^3 \/ 6 \+ x\^5 \/ 120/, {
    timeout: 15000,
  })

  await page.keyboard.press("Enter")
  await page.keyboard.type("solve(v = u + a * t, t) =>")
  await expect(page.locator("[data-np-answer]").nth(3)).toHaveAttribute("aria-label", /\(v - u\) \/ a/, {
    timeout: 15000,
  })
})

test("tab-navigable snippet autocomplete fills a taylor template", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("tayl")
  const firstLine = page.locator(".np-paper > p").first()
  await expect(firstLine).toContainText("tayl")
  // Focus can be lost if the editor remounts under load: retry the focus gesture
  // (click + caret to end of word) until suggestion computation has a chance to fire.
  await expect(async () => {
    await firstLine.click()
    await page.keyboard.press("End")
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10000 })
  await page.keyboard.press("Tab")
  const editor = page.locator(".np-paper")
  await expect(editor).toContainText("taylor(expr, x, 0, 5)")
  await page.keyboard.type("cos(x)")
  await page.keyboard.press("Tab") // -> x slot
  await page.keyboard.press("Tab") // -> 0 slot
  await page.keyboard.press("Tab") // -> 5 slot
  await page.keyboard.type("4")
  await expect(editor).toContainText("taylor(cos(x), x, 0, 4)")
  await page.keyboard.press("End")
  await page.keyboard.type(" =>")
  await expect(page.locator("[data-np-answer]").first()).toHaveAttribute("aria-label", /1 - x\^2 \/ 2 \+ x\^4 \/ 24/, {
    timeout: 15000,
  })
})

test("plot-only notebooks render the graph panel and unquoted solve typesets with work", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("plot(sin(x), -pi, pi) =>")
  await expect(page.locator(".np-answer-value").first()).toBeVisible({ timeout: 15000 })
  // open the Graph panel (wide screens expose the tab as a direct toggle button)
  await page.getByRole("button", { name: "Graph", exact: true }).click()
  // a plot-only notebook must not stay stuck on the loading state
  await expect(page.getByText("Updating graph…")).toHaveCount(0)
  const panel = page.getByRole("tabpanel", { name: "Graph" })
  await expect(panel.locator("polyline").first()).toBeVisible({ timeout: 10000 })
  await expect(panel).not.toHaveAttribute("aria-busy", "true")

  // unquoted solve typesets as MathML and unfolds numeric algebra work
  await page.keyboard.press("Enter")
  await page.keyboard.type("solve(2x + 3 = 11) =>")
  await expect(page.locator(".np-answer-value").nth(1)).toContainText("4", { timeout: 15000 })
  // the caret line stays raw for editing — move off it so the line typesets
  await page.keyboard.press("Enter")
  const solveLine = page.locator(".np-paper > p").nth(1)
  await expect(solveLine.locator("math").first()).toBeVisible()
  await page.locator("[data-np-answer]").nth(1).click()
  const work = page.locator(".np-work").first()
  await expect(work.locator("math").first()).toBeVisible()
  await expect(work).toContainText("subtract 3")
  await expect(work).toContainText("divide by 2")
  await expect(work).toContainText(/2\u2062?x\s*=\s*8/)
})
