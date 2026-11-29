import { expect, test, type Locator, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)
const popup = (page: Page) => page.locator(".np-suggest")

test("lines you aren't editing read as notation; clicking one edits it", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("r = 3")
  await page.keyboard.press("Enter")
  await page.keyboard.type("area = pi * r^2 / 2 =>")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")

  const area = line(page, 1)
  await expect(area.locator(".np-typeset mfrac")).toBeVisible()
  await expect(area.locator(".np-typeset msup")).toBeVisible()
  await expect(area.locator(".np-typeset")).toContainText("π")
  await expect(area.locator(".np-answer-value")).toHaveText("14.1372")

  // Clicking a symbol reopens the line inside the visual structure — the
  // active-line projection — rather than dropping to raw text.
  await area.locator(".np-typeset mi").first().click()
  await expect(area.locator(".np-typeset.np-active-notation")).toBeVisible()
  // The projection replaces nothing in the document: the raw source is intact.
  const text = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.getText())
  expect(text).toContain("area = pi * r^2 / 2 =>")
})

test("numbers in notation stay draggable", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("r = 3")
  await page.keyboard.press("Enter")
  await page.keyboard.type("r * 2 =>")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")

  const num = line(page, 0).locator(".np-typeset mn.np-num")
  await expect(num).toHaveText("3")
  const box = (await num.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()

  await expect(line(page, 1).locator(".np-answer-value")).not.toHaveText("6")
  await expect(line(page, 0).locator(".np-typeset mn.np-num")).not.toHaveText("3")
})

test("the command menu switches the notebook to source text", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("x = 1/2")
  await page.keyboard.press("Enter")
  await expect(line(page, 0).locator(".np-typeset mfrac")).toBeVisible()

  await page.keyboard.press("ControlOrMeta+k")
  await page.getByPlaceholder("Type a command or notebook name…").fill("plain text")
  await page.getByRole("option", { name: "Switch to Source view" }).click()
  await expect(page.locator(".np-typeset")).toHaveCount(0)
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")
  await expect(line(page, 0)).toBeVisible()
  // The exact typed source — slash, caret, everything literal.
  expect(await line(page, 0).innerText()).toBe("x = 1/2")
})

test("clicking a displayed number selects its source value without merging lines", async ({page}) => {
  await page.goto("/app#template=welcome")
  const quantity = page.locator(".np-paper > p", {hasText: "qty = 4"})
  await quantity.locator("[data-np-num]:visible").click()
  await page.keyboard.press("Backspace")
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", {hasText: "price = 12.50"})).toHaveCount(1)
  await expect(page.locator(".np-paper > p", {hasText: "qty = 5"})).toHaveCount(1)
  await expect(page.locator(".np-paper > p", {hasText: "total = price"}).locator(".np-answer-value")).toHaveText("62.50 USD")
})

test("number replacement and answer expansion follow their source after an earlier edit", async ({page}) => {
  await blankNotebook(page)
  await page.keyboard.type("// note\nx = 4\nx * 2 =>\n")
  await page.locator(".np-paper").evaluate((el) => (el as any).editor.commands.setTextSelection(4))
  await page.keyboard.type("a longer ")
  const variable = page.locator(".np-paper > p", {hasText: "x = 4"})
  await variable.locator("[data-np-num]:visible").click()
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", {hasText: "x = 5"})).toHaveCount(1)
  const answer = page.locator(".np-answer-value")
  await expect(answer).toHaveText("10")
  await answer.click()
  await expect(page.locator(".np-work")).toContainText("5 × 2")
})

/**
 * The drawn caret is pure paint, absolutely positioned over the token glyphs —
 * never a descendant of the math. Assert it lies over a target element instead:
 * center-x within the target's horizontal span and vertical overlap with it.
 */
async function expectCaretOver(target: Locator, scope: Locator) {
  const caret = scope.locator(".np-active-notation .np-notation-caret:visible").first()
  await expect(caret).toBeVisible()
  const c = await caret.boundingBox()
  const t = await target.first().boundingBox()
  expect(c).not.toBeNull()
  expect(t).not.toBeNull()
  expect(c!.x).toBeGreaterThanOrEqual(t!.x - 2)
  expect(c!.x).toBeLessThanOrEqual(t!.x + t!.width + 2)
  expect(c!.y).toBeGreaterThanOrEqual(t!.y - 4)
  expect(c!.y + c!.height).toBeLessThanOrEqual(t!.y + t!.height + 6)
}

/** The PM document text — the single source of truth assertions use. */
async function docText(page: Page): Promise<string> {
  return page.evaluate(() => (document.querySelector(".np-paper") as any).editor.getText())
}

test("an incomplete fraction shows a structured empty denominator without touching the document", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj).toBeVisible()
  await expect(proj.locator("mfrac")).toBeVisible()
  // The virtual hole renders as a visible empty box…
  await expect(proj.locator(".np-notation-slot")).toBeVisible()
  // …and the drawn caret lies over the denominator (the hole is still in flow)…
  await expectCaretOver(proj.locator("mfrac > *:nth-child(2)").first(), line(page, 0))
  // …while the document itself holds exactly what was typed.
  expect(await docText(page)).toBe("1/")
})

test("typing a complete fraction projects it with the caret in the denominator", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/2")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("mfrac")).toBeVisible()
  await expectCaretOver(proj.locator("mfrac > *:nth-child(2)").first(), line(page, 0))
  expect(await docText(page)).toBe("1/2")
})

test("arrow keys move between numerator and denominator and edits evaluate", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/2")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("mfrac")).toBeVisible()
  // Caret after the 2 (pos 4). Up into the numerator: it has one character,
  // so the caret lands after the 1 — typing extends it in place, 1 → 12.
  const caretAt = () => page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)
  expect(await caretAt()).toBe(4)
  await page.keyboard.press("ArrowUp")
  expect(await caretAt()).toBe(2)
  await page.keyboard.type("2")
  expect(await docText(page)).toBe("12/2")
  // Back down into the denominator — column two is past its single character,
  // so the caret clamps to its end — typing extends it, 2 → 21.
  await page.keyboard.press("ArrowDown")
  expect(await caretAt()).toBe(5)
  await page.keyboard.type("1")
  expect(await docText(page)).toBe("12/21")
  await page.keyboard.type(" =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("0.5714")
  // Reload keeps exactly what was typed.
  await page.reload()
  await expect(line(page, 0)).toContainText("12/21")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("0.5714")
})

test("vertical navigation descends nesting levels and keeps column zero", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("(2^3)/4")
  const caretAt = () => page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)
  // Into the exponent: caret after the 3.
  await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.commands.setTextSelection(5))
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // First Down: exponent → base of the same power.
  await page.keyboard.press("ArrowDown")
  expect(await caretAt()).toBe(3)
  // Second Down: out of the power, numerator → denominator of the fraction.
  await page.keyboard.press("ArrowDown")
  expect(await caretAt()).toBe(8)
  // Column zero stays zero: from the very start of a numerator, Down lands
  // at the very start of the denominator.
  await blankNotebook(page)
  await page.keyboard.type("12/34")
  await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.commands.setTextSelection(1))
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await page.keyboard.press("ArrowDown")
  expect(await caretAt()).toBe(4)
  // The drawn caret sits at the start of the denominator — typing extends it there.
  await expectCaretOver(line(page, 0).locator(".np-active-notation mfrac > *:nth-child(2)").first(), line(page, 0))
  await page.keyboard.type("9")
  expect(await docText(page)).toBe("12/934")
})

test("arrow keys move between a subscript and its base", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("x_2")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("msub")).toBeVisible()
  const caretAt = () => page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)
  // Caret ends after the subscript. Up into the base — typing extends the base.
  expect(await caretAt()).toBe(4)
  await page.keyboard.press("ArrowUp")
  await page.keyboard.type("y")
  expect(await docText(page)).toBe("xy_2")
  // Back down into the subscript — typing extends exactly it.
  await page.keyboard.press("ArrowDown")
  await page.keyboard.type("3")
  expect(await docText(page)).toBe("xy_23")
})

test("nested structures render and parentheses never duplicate", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("sqrt(1/4) =>")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("msqrt")).toBeVisible()
  await expect(proj.locator("msqrt mfrac")).toBeVisible()
  const text = await docText(page)
  expect(text.startsWith("sqrt(1/4)")).toBe(true)
  // Exactly one closing parenthesis for sqrt and one for the fraction's group-free form.
  expect((text.match(/\)/g) ?? []).length).toBe(1)
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("0.5")
})

test("clicking one of repeated operands edits only that occurrence", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("2/2 + 2")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("mfrac")).toBeVisible()
  // Click the middle of the denominator (the second 2, inside the fraction).
  const den = proj.locator("mfrac > *:nth-child(2) [data-slot-from]").first()
  const box = (await den.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.type("3")
  const text = await docText(page)
  expect(text).toMatch(/^2\/32 \+ 2|^2\/23 \+ 2/)
})

test("the fraction structure suggestion fills slots with Tab and exits at the end", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("fraction")
  await expect(popup(page)).toBeVisible()
  await page.keyboard.press("Tab")
  expect(await docText(page)).toBe("(a)/(b)")
  // First slot selected — typing replaces the placeholder.
  await page.keyboard.type("1+2")
  await page.keyboard.press("Tab")
  await page.keyboard.type("3+3")
  await page.keyboard.press("Tab")
  // Exited at the very end of the template, after both closers.
  expect(await docText(page)).toBe("(1+2)/(3+3)")
  await page.keyboard.type(" =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("0.5")
})

test("the matrix structure suggestion navigates every cell with Tab", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("matrix")
  await expect(popup(page)).toBeVisible()
  await page.keyboard.press("Tab")
  expect(await docText(page)).toBe("[[a, b], [c, d]]")
  await page.keyboard.type("1")
  for (const value of ["2", "3", "4"]) {
    await page.keyboard.press("Tab")
    await page.keyboard.type(value)
  }
  await page.keyboard.press("Tab")
  // Tab past the last cell lands after both closing brackets.
  const text = await docText(page)
  expect(text).toBe("[[1, 2], [3, 4]]")
  const caret = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)
  const end = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.content.size - 1)
  expect(caret).toBe(end)
  // And vertical navigation moves within the same column of the matrix: the
  // caret in the bottom-right cell (4) goes Up into the top-right cell (2) —
  // typing there changes the 2, not the 3 or the 4.
  // Caret after the 4 (end of the bottom-right cell leaf).
  await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.commands.setTextSelection(15))
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("mtable")).toBeVisible()
  await page.keyboard.press("ArrowUp")
  await page.keyboard.type("9")
  expect(await docText(page)).toBe("[[1, 29], [3, 4]]")
})

test("plain text mode, undo, and copy stay authoritative over the projection", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/")
  // ProseMirror batches undo by time: a pause makes the 2 its own undo step.
  await page.waitForTimeout(600)
  await page.keyboard.type("2")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("mfrac")).toBeVisible()
  // Undo reverts the document, projection follows.
  await page.keyboard.press("ControlOrMeta+z")
  expect(await docText(page)).toBe("1/")
  // Copying the line copies the real source text, never typeset markup.
  await page.keyboard.press("ControlOrMeta+Shift+z")
  expect(await docText(page)).toBe("1/2")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("ControlOrMeta+c")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1/2")
})

test("a selection across operands shows real source and replaces exactly", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("2/3")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // Shift+arrows select the whole formula: the projection cannot draw a
  // cross-token selection, so the line edits as honest plain source.
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toHaveCount(0)
  expect(await docText(page)).toBe("2/3")
  // Typing replaces exactly the selected characters.
  await page.keyboard.type("5")
  expect(await docText(page)).toBe("5")
})

test("selecting one whole token keeps a visual selection in the structure", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("7/8")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // Caret is at the end after typing: Shift+ArrowLeft selects the denominator
  // token exactly — no script-injected selection, just real keys.
  await page.keyboard.press("Shift+ArrowLeft")
  // The browser extends the DOM selection natively; ProseMirror adopts it on
  // the asynchronous selectionchange — poll instead of reading one frame early.
  await expect.poll(() => page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return `${ed.state.selection.from}:${ed.state.selection.to}`
  })).toBe("3:4")
  await expect(line(page, 0).locator(".np-active-notation .np-notation-selected")).toBeVisible()
  // Replacing the token changes exactly it.
  await page.keyboard.type("9")
  expect(await docText(page)).toBe("7/9")
})

test("an active IME composition edits raw source and the projection returns after", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/2")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await page.evaluate(() => {
    document.querySelector(".np-paper")!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
  })
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toHaveCount(0)
  await page.evaluate(() => {
    document.querySelector(".np-paper")!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))
  })
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
})

test("the drawn caret and the empty slot have real geometry", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/2")
  const caretBox = await line(page, 0).locator(".np-notation-caret").first().boundingBox()
  expect(caretBox).not.toBeNull()
  expect(caretBox!.height).toBeGreaterThan(3)
  expect(caretBox!.width).toBeGreaterThan(0)
  expect(caretBox!.width).toBeLessThan(4)
  await blankNotebook(page)
  await page.keyboard.type("1/")
  const holeBox = await line(page, 0).locator(".np-notation-hole").first().boundingBox()
  expect(holeBox).not.toBeNull()
  expect(holeBox!.height).toBeGreaterThan(3)
  expect(holeBox!.width).toBeGreaterThan(3)
})

test("the caret at the end of a parenthesized formula is drawn at the math's trailing edge", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("sqrt(9)")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj.locator("msqrt")).toBeVisible()
  const caret = proj.locator(".np-notation-caret:visible")
  await expect(caret).toBeVisible()
  const c = await caret.boundingBox()
  const m = await proj.locator("math").boundingBox()
  expect(c).not.toBeNull()
  expect(m).not.toBeNull()
  // At the root's trailing edge, not inside the radical — and paint only,
  // never a descendant of the math.
  expect(Math.abs(c!.x - (m!.x + m!.width))).toBeLessThan(6)
  expect(proj.locator("math .np-notation-caret")).toHaveCount(0)
  expect(await docText(page)).toBe("sqrt(9)")
})
