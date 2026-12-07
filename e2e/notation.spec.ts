import { expect, test, type Locator, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)
/** The line's exact source text — authoritative document bytes, never the projection. */
const lineSource = (page: Page, n: number) =>
  page.evaluate((i) => (document.querySelector(".np-paper") as any).editor.state.doc.child(i).textContent, n)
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

  // The first evaluated answer dismisses onboarding and moves the paper.
  // Measure the drag target after that layout change.
  await expect(line(page, 1).locator(".np-answer-value")).toHaveText("6")
  await expect(page.getByRole("region", { name: "Getting started" })).toBeHidden()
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

test("clicking a displayed number selects its source value without merging lines", async ({ page }) => {
  await page.goto("/app#template=welcome")
  const quantity = page.locator(".np-paper > p", { hasText: "qty = 4" })
  await quantity.locator("[data-np-num]:visible").click()
  await page.keyboard.press("Backspace")
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", { hasText: "price = 12.50" })).toHaveCount(1)
  await expect(page.locator(".np-paper > p", { hasText: "qty = 5" })).toHaveCount(1)
  await expect(page.locator(".np-paper > p", { hasText: "total = price" }).locator(".np-answer-value")).toHaveText(
    "62.50 USD",
  )
})

test("number replacement and answer expansion follow their source after an earlier edit", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("// note\nx = 4\nx * 2 =>\n")
  await page.locator(".np-paper").evaluate((el) => (el as any).editor.commands.setTextSelection(4))
  await page.keyboard.type("a longer ")
  const variable = page.locator(".np-paper > p", { hasText: "x = 4" })
  await variable.locator("[data-np-num]:visible").click()
  await page.keyboard.type("5")
  await expect(page.locator(".np-paper > p", { hasText: "x = 5" })).toHaveCount(1)
  const answer = page.locator(".np-answer-value")
  await expect(answer).toHaveText("10")
  await answer.click()
  await expect(page.locator(".np-work")).toContainText(/5\s*×\s*2/)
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

test("a selection across a whole fraction marks it as one object and replaces exactly", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("2/3")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // Shift+arrows select the whole formula: numerator, slash and denominator
  // are all covered — the fraction marks as one selected object.
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj).toBeVisible()
  await expect(proj.locator("mfrac")).toBeVisible()
  await expect.poll(() => proj.locator("mfrac.np-notation-selected").count()).toBe(1)
  expect(await docText(page)).toBe("2/3")
  // Typing replaces exactly the selected characters.
  await page.keyboard.type("5")
  expect(await docText(page)).toBe("5")
})

test("selecting tokens inside a group keeps the notation and wraps them exactly", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("18/(4 + 2) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("3", { timeout: 10000 })
  // Keyboard-select exactly `4 + 2` backwards/forwards with shift.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    const text = ed.state.doc.child(0).textContent
    const a = text.indexOf("4 + 2")
    const start = ed.state.doc.resolve(1).before(1) + 1
    ed.commands.setTextSelection({ from: start + a, to: start + a + 5 })
  })
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj).toBeVisible()
  // Every covered token is marked — nothing dropped to source.
  expect(await proj.locator(".np-notation-selected").count()).toBe(3)
  // Wrapping the selection in parens edits exactly those characters.
  await page.keyboard.type("(")
  expect(await lineSource(page, 0)).toBe("18/((4 + 2)) =>")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await lineSource(page, 0)).toBe("18/(4 + 2) =>")
})

test("a partial selection across two numbers paints exactly its characters", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("18/(12 + 34) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("0.3913", { timeout: 10000 })
  // Caret just before the 4 of 34, then Shift+Left five times selects `2 + 3`
  // — the tail of 12, the whole plus, the head of 34.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    const text = ed.state.doc.child(0).textContent
    const start = ed.state.doc.resolve(1).before(1) + 1
    ed.commands.setTextSelection(start + text.indexOf("34") + 1)
  })
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft")
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj).toBeVisible()
  // Two partial highlights — one per number — plus the whole plus sign.
  expect(await proj.locator(".np-notation-selink:visible").count()).toBe(2)
  expect(await proj.locator("mn.np-notation-selected").count()).toBe(0)
  // Replacing exactly the selection: 12 + 34 loses `2 + 3` and gains 9.
  await page.keyboard.type("9")
  expect(await lineSource(page, 0)).toBe("18/(194) =>")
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
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ed = (document.querySelector(".np-paper") as any).editor
        return `${ed.state.selection.from}:${ed.state.selection.to}`
      }),
    )
    .toBe("3:4")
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

test("the caret just inside an opening bracket belongs to the operand, not the fence", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("(12/34)")
  // Just after the opener: the drawn caret sits over the numerator's first
  // number — where the next digit would land — not on the tall fence.
  await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.commands.setTextSelection(2))
  const proj = line(page, 0).locator(".np-typeset.np-active-notation")
  await expect(proj).toBeVisible()
  await expectCaretOver(proj.locator("mfrac mn").first(), line(page, 0))
  // Down lands at the very start of the denominator (PM position 5) and the
  // digit inserts exactly there.
  await page.keyboard.press("ArrowDown")
  expect(await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)).toBe(5)
  await page.keyboard.type("9")
  expect(await docText(page)).toBe("(12/934)")
})

test("typed parentheses wrap, close and divide inline in the live notation", async ({ page }) => {
  await blankNotebook(page)
  // "(" on a blank line pairs immediately and the empty slot is visible.
  await page.keyboard.type("(")
  await expect(page.locator(".np-active-notation .np-notation-hole")).toBeVisible()
  expect(await lineSource(page, 0)).toBe("()")

  // Typing through the pair: the closer steps over, the division stacks once.
  await page.keyboard.type("8/4)")
  await page.keyboard.type("/2 =>")
  expect(await lineSource(page, 0)).toBe("(8/4)/2 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("1", { timeout: 10000 })
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")
  const rendered = line(page, 0)
  expect(await rendered.locator("mfrac").count()).toBe(1)
  // One fraction: numerator carries the grouped inline division, denominator the 2.
  // MathML nodes have no innerText — textContent carries the same glyphs here.
  const numText = await rendered
    .locator("mfrac > mrow")
    .first()
    .evaluate((el) => el.textContent ?? "")
  expect(numText.replace(/\s/g, "")).toContain("(8÷4)")
  expect(await rendered.locator(".np-group").count()).toBe(1)
})

test("a group in the denominator keeps its parentheses and evaluates exactly", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("8/(4/2) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("4", { timeout: 10000 })
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")
  const rendered = line(page, 0)
  expect(await rendered.locator("mfrac").count()).toBe(1)
  const rows = rendered.locator("mfrac > mrow")
  expect((await rows.nth(0).evaluate((el) => el.textContent ?? "")).trim()).toBe("8")
  expect((await rows.nth(1).evaluate((el) => el.textContent ?? "")).replace(/\s/g, "")).toContain("(4÷2)")
})

test("edits before and after the closing bracket land inside and outside the group", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("(4/2)")
  // Caret is right after the stepped-over closer — outside the group.
  await page.keyboard.type("+1")
  expect(await lineSource(page, 0)).toBe("(4/2)+1")
  // Three steps left put the caret exactly before the closer: the next digit
  // lands inside the group in the source, not after it.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("3")
  expect(await lineSource(page, 0)).toBe("(4/23)+1")
  // Exactly after the closer again: outside.
  await page.keyboard.press("ArrowRight")
  await page.keyboard.type("0")
  expect(await lineSource(page, 0)).toBe("(4/23)0+1")
})

test("selecting part of a calculation and typing ( wraps it in one undo step", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("8/4/2 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("1", { timeout: 10000 })
  // Select exactly the `4/2` characters (line offsets 2..5).
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    const start = ed.state.doc.resolve(1).before(1) + 1
    ed.commands.setTextSelection({ from: start + 2, to: start + 5 })
  })
  await page.keyboard.type("(")
  expect(await lineSource(page, 0)).toBe("8/(4/2) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("4", { timeout: 10000 })
  // One undo removes exactly the wrap — not the typing before it.
  await page.keyboard.press("ControlOrMeta+z")
  expect(await lineSource(page, 0)).toBe("8/4/2 =>")
})

test("parentheses inside quoted text and prose never pair or step over", async ({ page }) => {
  await blankNotebook(page)
  // Typed straight through: inside the unterminated string the ( is literal,
  // with no closer added.
  await page.keyboard.type('y = "abc(')
  expect(await lineSource(page, 0)).toBe('y = "abc(')
  // A plain note line: no pairing either.
  await page.keyboard.press("Enter")
  await page.keyboard.type("a note about things")
  await page.keyboard.type("(")
  expect(await lineSource(page, 1)).toBe("a note about things(")
})

test("backspace inside a quoted pair deletes only the literal bracket", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type('y = "()"')
  // The ( inside the quotes never paired — these are two literal characters.
  // Step between them and backspace once: only the opener is deleted.
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Backspace")
  expect(await lineSource(page, 0)).toBe('y = ")"')
})

test("a composition suppresses pairing until it ends", async ({ page }) => {
  await blankNotebook(page)
  const result = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    const view = ed.view
    view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
    const event = new KeyboardEvent("keydown", { key: "(", isComposing: true, cancelable: true, bubbles: true })
    view.dom.dispatchEvent(event)
    return { prevented: event.defaultPrevented, text: ed.state.doc.textBetween(0, ed.state.doc.content.size) }
  })
  // Not handled, not prevented, nothing inserted — the composition owns the input.
  expect(result.prevented).toBe(false)
  expect(result.text).toBe("")
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.view.dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))
  })
  await page.keyboard.type("(")
  expect(await lineSource(page, 0)).toBe("()")
})

test("the matched pair paints only beside its fences, never in the source", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("(4/2)+1")
  const matched = () => page.locator(".np-active-notation .np-matched-fence").count()
  // Caret ends the line — far from the brackets: nothing lights up.
  expect(await matched()).toBe(0)
  const docText = await page.evaluate(() => (document.querySelector(".np-paper") as any).editor.getText())
  expect(docText).not.toContain("np-matched-fence")
  // Walk leftwards: beside the closer the pair appears, exactly two fences.
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft")
  await expect.poll(matched).toBe(2)
  // Deeper inside the group, away from either fence: gone again.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft")
  await expect.poll(matched).toBe(0)
})

test("a real drag across tokens selects in the projection, over 24 characters or unsafe ranges fall back", async ({
  page,
}) => {
  await blankNotebook(page)
  await page.keyboard.type("12 + 34")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Enter")
  // Real pointer drag across the inactive notation: starts inactive, keeps
  // dragging through the live projection successor.
  // Start on the + operator: numbers own scrubbing, other ink owns selection.
  const plus = line(page, 0).locator(".np-typeset mo", { hasText: "+" }).first()
  const whole = line(page, 0).locator(".np-typeset").first()
  const a = await plus.boundingBox()
  const b = await whole.boundingBox()
  await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2)
  await page.mouse.down()
  await page.mouse.move(b!.x + b!.width - 4, a!.y + a!.height / 2, { steps: 6 })
  await page.mouse.up()
  const sel = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
  })
  expect(sel.length).toBeGreaterThan(3)
  expect(sel).toContain("+")

  // Over 24 characters: still projects — length is not the constraint.
  await blankNotebook(page)
  await page.keyboard.type("111 + 222 + 333 + 444 + 555")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await expect.poll(() => line(page, 0).locator(".np-notation-selected").count()).toBeGreaterThan(4)

  // Across the answer arrow: falls back to honest source, which stays intact.
  await blankNotebook(page)
  await page.keyboard.type("1 + 1 =>")
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+End")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toHaveCount(0)
  expect(await docText(page)).toBe("1 + 1 =>")
})

test("selecting /3 inside a fraction falls back instead of painting a misleading digit", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("x = 2/3")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // Select exactly the slash and the denominator digit.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 6, to: 8 }) // "/3" in "x = 2/3"
  })
  await page.waitForTimeout(150)
  // No digit-only highlight may suggest the operator is safe.
  expect(await line(page, 0).locator(".np-notation-selected").count()).toBe(0)
  expect(await line(page, 0).locator(".np-notation-selink").count()).toBe(0)
  // Replacing the selection edits exactly the selected source.
  await page.keyboard.type("*5")
  expect(await docText(page)).toBe("x = 2*5")
})

test("the interior of a grouped sum still typesets its selection", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("18/(4 + 2) =>")
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 5, to: 10 }) // "4 + 2"
  })
  await expect.poll(() => line(page, 0).locator(".np-notation-selected").count()).toBeGreaterThan(2)
})

test("nested structures: radical geometry bounds the inside, double-click selects the whole call", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("sqrt(sum(i/2 + 1, i, 1, 4) + sqrt(9) + 24) + 7 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("13", { timeout: 10000 })
  await expect(line(page, 0).locator(".np-typeset.np-active-notation")).toBeVisible()
  // The outer radical's box contains the last inside term (24) and excludes the outer 7.
  const boxes = await page.evaluate(() => {
    const proj = document.querySelector(".np-active-notation")!
    const radical = proj.querySelector("msqrt")!
    const r = radical.getBoundingClientRect()
    const inside = [...proj.querySelectorAll("mn")].find((el) => el.textContent === "24")!.getBoundingClientRect()
    const outside = [...proj.querySelectorAll("mn")].find((el) => el.textContent === "7")!.getBoundingClientRect()
    return {
      inside: inside.left >= r.left - 1 && inside.right <= r.right + 1,
      outsideBeyond: outside.left >= r.right - 1,
    }
  })
  expect(boxes.inside).toBe(true)
  expect(boxes.outsideBeyond).toBe(true)

  // A real double-click on the ∑ glyph selects exactly the written call.
  const sign = line(page, 0).locator(".np-series > munderover > mo[largeop]").first()
  await sign.dblclick()
  const selected = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
  })
  expect(selected).toBe("sum(i/2 + 1, i, 1, 4)")
  // The fully covered series marks as one selected object and stays typeset.
  await expect(line(page, 0).locator(".np-series.np-notation-selected").first()).toBeVisible()
  // Replacing and undoing touches exactly the call's source.
  await page.keyboard.type("9")
  expect(await docText(page)).toBe("sqrt(9 + sqrt(9) + 24) + 7 =>")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await docText(page)).toBe("sqrt(sum(i/2 + 1, i, 1, 4) + sqrt(9) + 24) + 7 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("13", { timeout: 10000 })
})

test("radical index taps edit the index, not the whole root", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("nthroot(16, 4) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("2", { timeout: 10000 })
  // A real double-click on the index digit selects it — replacing changes the
  // exponent only, never the whole root.
  const indexDigit = line(page, 0).locator(".np-active-notation mroot mn", { hasText: "4" }).first()
  await indexDigit.dblclick()
  await page.keyboard.type("2")
  expect(await lineSource(page, 0)).toBe("nthroot(16, 2) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("4", { timeout: 10000 })
})

test("double-clicking the radical hook selects exactly the written root", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.insertText("sqrt(16) + 1 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("5", { timeout: 10000 })
  const boxes = await page.evaluate(() => {
    const radical = document.querySelector(".np-active-notation msqrt")!
    const inner = radical.querySelector(":scope > mrow")!
    const r = radical.getBoundingClientRect()
    const i = inner.getBoundingClientRect()
    return { rx: r.x, ry: r.y, rh: r.height, ix: i.x }
  })
  // Halfway between the radical's left edge and the radicand's start: the hook.
  await page.mouse.dblclick((boxes.rx + boxes.ix) / 2, boxes.ry + boxes.rh / 2)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { doc, selection } = (document.querySelector(".np-paper") as any).editor.state
        return doc.textBetween(selection.from, selection.to)
      }),
    )
    .toBe("sqrt(16)")
  await expect(line(page, 0).locator("msqrt.np-notation-selected").first()).toBeVisible()
  await page.keyboard.type("4")
  expect(await lineSource(page, 0)).toBe("4 + 1 =>")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await lineSource(page, 0)).toBe("sqrt(16) + 1 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("5", { timeout: 10000 })
})

test("sum limits vertical navigation reaches bounds and body without trapping keys", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("sum(i/2, i, 1, 4) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("5", { timeout: 10000 })
  // Start just after the body's i (text index 4 → PM 6 after it).
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection(6)
    ed.commands.focus()
  })
  const caretAt = () => page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.selection.from)
  // Down from the numerator lands in the denominator (the 2).
  await page.keyboard.press("ArrowDown")
  await expect.poll(caretAt).toBe("sum(i/2, i, 1, 4) =>".indexOf("2") + 2)
  // Down again reaches the lower limit (the 1).
  await page.keyboard.press("ArrowDown")
  await expect.poll(caretAt).toBe("sum(i/2, i, 1, 4) =>".indexOf("1") + 2)
  // Up returns to the body; up again reaches the upper limit (the 4).
  await page.keyboard.press("ArrowUp")
  await expect.poll(caretAt).toBe("sum(i/2, i, 1, 4) =>".indexOf("i") + 2)
  await page.keyboard.press("ArrowUp")
  await expect.poll(caretAt).toBe("sum(i/2, i, 1, 4) =>".indexOf("4") + 2)
  // Shift-select the limit digit and replace it — exact source, exact result.
  await page.keyboard.press("Shift+ArrowLeft")
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { doc, selection } = (document.querySelector(".np-paper") as any).editor.state
        return doc.textBetween(selection.from, selection.to)
      }),
    )
    .toBe("4")
  await page.keyboard.type("5")
  expect(await docText(page)).toBe("sum(i/2, i, 1, 5) =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("7.5", { timeout: 10000 })
})

test("summation completion inserts the structure and edits evaluate", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("summation")
  await expect(popup(page)).toBeVisible()
  await page.keyboard.press("Tab")
  await expect.poll(async () => (await docText(page)).includes("sum(")).toBe(true)
  // Fill each slot by typing, Tab between them, Tab past the end to exit.
  await page.keyboard.type("k^2")
  await page.keyboard.press("Tab")
  await page.keyboard.type("k")
  await page.keyboard.press("Tab")
  await page.keyboard.type("2")
  await page.keyboard.press("Tab")
  await page.keyboard.type("3")
  await page.keyboard.press("Tab")
  await page.keyboard.type(" + 1 =>")
  expect(await docText(page)).toBe("sum(k^2, k, 2, 3) + 1 =>")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("14", { timeout: 10000 })
})

test("horizontal arrows cross the fraction bridge and swap selected operands", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1/2 =>")
  await expect(line(page, 0).locator(".np-active-notation mfrac")).toBeVisible()
  // A real double-click on the denominator digit selects exactly it.
  const den = line(page, 0).locator(".np-active-notation mfrac > :nth-child(2) mn").first()
  await den.dblclick()
  const selectionText = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
    })
  await expect.poll(selectionText).toBe("2")
  // Left swaps the selection to the numerator; Right back to the denominator.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(selectionText).toBe("1")
  await page.keyboard.press("ArrowRight")
  await expect.poll(selectionText).toBe("2")
  // Left again, then typing replaces only the numerator.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(selectionText).toBe("1")
  await page.keyboard.type("3")
  expect(await lineSource(page, 0)).toBe("3/2 =>")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await lineSource(page, 0)).toBe("1/2 =>")
})

test("horizontal arrows do not jump out of a parenthesized numerator", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("(1 + 2) / 3 =>")
  await expect(line(page, 0).locator(".np-active-notation mfrac")).toBeVisible()
  // Select the denominator by double-clicking it.
  const den = line(page, 0).locator(".np-active-notation mfrac > :nth-child(2) mn").first()
  await den.dblclick()
  const selectionText = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
    })
  await expect.poll(selectionText).toBe("3")
  // The numerator's adjacent leaf is fenced inside parentheses: Left must not
  // select the 2 across the ')'. The selection collapses to its left edge.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(selectionText).toBe("")
  const caretInLine = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.selection.from - ed.state.selection.$from.start(1)
    })
  await expect.poll(caretInLine).toBe(10) // just before the 3
  expect(await lineSource(page, 0)).toBe("(1 + 2) / 3 =>")
})

test("horizontal arrows cross a spaced fraction bridge in one key", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("12   /   34 =>")
  await expect(line(page, 0).locator(".np-active-notation mfrac")).toBeVisible()
  // The first successful calculation dismisses onboarding above the editor.
  await expect(page.getByRole("region", { name: "Getting started" })).toBeHidden()
  // Click just before the 3: the caret lands at the denominator's leading edge.
  const den = line(page, 0).locator(".np-active-notation mfrac > :nth-child(2) mn").first()
  const box = await den.boundingBox()
  await page.mouse.click(box!.x + 1, box!.y + box!.height / 2)
  const caretInLine = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.selection.from - ed.state.selection.$from.start(1)
    })
  await expect.poll(caretInLine).toBe(9)
  // Left crosses bridge and whitespace in one key: just after the 12.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(caretInLine).toBe(2)
  // Right crosses back: just before the 34.
  await page.keyboard.press("ArrowRight")
  await expect.poll(caretInLine).toBe(9)
  // Typing there edits exactly that position.
  await page.keyboard.type("5")
  expect(await lineSource(page, 0)).toBe("12   /   534 =>")
})

test("horizontal arrows cross a spaced power bridge in one key", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("12   ^   3 =>")
  await expect(line(page, 0).locator(".np-active-notation msup")).toBeVisible()
  const exp = line(page, 0).locator(".np-active-notation msup > :nth-child(2) mn").first()
  const box = await exp.boundingBox()
  await page.mouse.click(box!.x + 1, box!.y + box!.height / 2)
  const caretInLine = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.selection.from - ed.state.selection.$from.start(1)
    })
  await expect.poll(caretInLine).toBe(9)
  await page.keyboard.press("ArrowLeft")
  await expect.poll(caretInLine).toBe(2)
  await page.keyboard.press("ArrowRight")
  await expect.poll(caretInLine).toBe(9)
  // Both operand digits keep their ordinary interior boundaries.
  await page.keyboard.press("ArrowRight")
  await expect.poll(caretInLine).toBe(10)
})

test("theta is one hop: clicks land on edges and arrows traverse the spelling", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("theta = 0.5\n")
  await page.keyboard.type("y = sin(theta) =>")
  await expect(line(page, 1).locator(".np-active-notation")).toBeVisible()
  // The written parens are mapped in the projection.
  await expect(line(page, 1).locator('.np-active-notation mo[stretchy="false"][data-slot-from]')).toHaveCount(2)
  // Click right of center on the rendered θ — the caret lands on an edge,
  // never inside the five hidden letters (line offsets 8..13 in `y = sin(theta) =>`).
  expect(await lineSource(page, 1)).toBe("y = sin(theta) =>")
  const theta = line(page, 1).locator(".np-active-notation mi").filter({ hasText: "θ" }).first()
  await expect(theta).toBeVisible()
  // The projection re-typesets when the evaluation lands; wait for a frame
  // where the glyph is actually measurable rather than mid-replacement.
  let box: Awaited<ReturnType<typeof theta.boundingBox>> = null
  await expect
    .poll(async () => {
      box = await theta.boundingBox()
      return box != null
    })
    .toBe(true)
  await page.mouse.click(box!.x + box!.width * 0.8, box!.y + box!.height / 2)
  const caretInLine = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.selection.from - ed.state.selection.$from.start(1)
    })
  await expect.poll(caretInLine).toBe(13)
  // Left traverses the whole spelling in one key, Right traverses back.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(caretInLine).toBe(8)
  await page.keyboard.press("ArrowRight")
  await expect.poll(caretInLine).toBe(13)
  // The projection — and its parentheses — survive the whole trip.
  await expect(line(page, 1).locator(".np-active-notation")).toBeVisible()
  expect(await lineSource(page, 1)).toBe("y = sin(theta) =>")
})

test("a projected digit moves before a pending repaint", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("12/34")
  // The mfrac projects while evaluation repaints are still in flight — do not
  // wait for a painted caret or any answer.
  await expect(line(page, 0).locator(".np-active-notation mfrac")).toBeVisible()
  // Observe the keydown itself: the horizontal move must already be committed
  // synchronously, not depend on the browser's later selectionchange.
  await page.evaluate(() => {
    ;(window as any).__npArrowOffsets = null
    document.addEventListener(
      "keydown",
      (e) => {
        if ((e as KeyboardEvent).key !== "ArrowLeft") return
        const ed = (document.querySelector(".np-paper") as any).editor
        ;(window as any).__npArrowOffsets = [
          (e as KeyboardEvent).defaultPrevented,
          ed.state.selection.$from.parentOffset,
        ]
      },
      { once: true },
    )
  })
  await page.keyboard.press("ArrowLeft")
  expect(await page.evaluate(() => (window as any).__npArrowOffsets)).toEqual([true, 4])
  // Typing lands exactly where the committed caret put it: inside the 34.
  await page.keyboard.type("9")
  expect(await lineSource(page, 0)).toBe("12/394")
})

test("source mode arrows move character by character with no jumps", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("mathpad.typeset", "off")
    } catch {}
  })
  await blankNotebook(page)
  await page.keyboard.type("12   /   34")
  await expect(line(page, 0)).toContainText("12   /   34")
  await expect(line(page, 0).locator(".np-active-notation")).toHaveCount(0)
  const caretInLine = () =>
    page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.selection.from - ed.state.selection.$from.start(1)
    })
  // Caret starts after the last digit; every step left crosses exactly one
  // character, whitespace and operator included — no bridge jumps without a
  // projection.
  await expect.poll(caretInLine).toBe(11)
  for (let at = 10; at >= 0; at--) {
    await page.keyboard.press("ArrowLeft")
    await expect.poll(caretInLine).toBe(at)
  }
})

test("typing L = on the way to L => shows no error, keeps L a variable, and preserves font/height", async ({
  page,
}) => {
  await blankNotebook(page)
  await page.keyboard.type("L = 1 m")
  await page.keyboard.press("Enter")
  await page.keyboard.type("g = 9.81 m/s^2")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.type("T = 2 * pi * sqrt(L / g) =>")
  await expect(line(page, 4).locator(".np-answer-value")).toContainText("2.0061 s")

  // Move to the blank line 3 above T and type `L` then ` =` (mid-way to `=>`).
  await line(page, 3).click()
  await page.keyboard.type("L")
  await expect(line(page, 3).locator(".np-active-notation mi.np-var")).toHaveText("L")
  const before = await line(page, 3).evaluate((el) => {
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    const caret = el.querySelector<HTMLElement>(".np-notation-caret")
    return {
      fontSize: parseFloat(cs.fontSize),
      height: rect.height,
      caretHeight: caret ? caret.getBoundingClientRect().height : 0,
    }
  })

  await page.keyboard.type(" =")
  // Wait past the 30ms worker debounce so any broken error/re-eval would have landed.
  await page.waitForTimeout(250)

  // No error on the active line, L stays an italic variable (not upright Liter),
  // font size and line height do not jump, and T below stays intact.
  await expect(line(page, 3).locator(".np-answer-error")).toHaveCount(0)
  await expect(line(page, 3).locator(".np-active-notation mi.np-var")).toHaveText("L")
  await expect(line(page, 3).locator(".np-active-notation .np-tunit")).toHaveCount(0)
  await expect(line(page, 4).locator(".np-answer-value")).toContainText("2.0061 s")

  const during = await line(page, 3).evaluate((el) => {
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    const caret = el.querySelector<HTMLElement>(".np-notation-caret")
    return {
      fontSize: parseFloat(cs.fontSize),
      height: rect.height,
      caretHeight: caret ? caret.getBoundingClientRect().height : 0,
    }
  })
  expect(during.fontSize).toBeCloseTo(before.fontSize, 1)
  expect(during.height).toBeCloseTo(before.height, 1)
  expect(Math.abs(during.caretHeight - before.caretHeight)).toBeLessThan(6)

  // Finishing `>` evaluates L => 1 m smoothly.
  await page.keyboard.type(">")
  await expect(line(page, 3).locator(".np-answer-value")).toHaveText("1 m")

  // Leaving an abandoned `L =` on another line DOES report the incomplete assignment.
  await page.keyboard.press("Backspace")
  await page.waitForTimeout(150)
  await expect(line(page, 3).locator(".np-answer-error")).toHaveCount(0)
  await line(page, 0).click()
  await expect(line(page, 3).locator(".np-answer-error")).toBeVisible()
})

test("featured demo keeps font size steady when typing v = on the way to v =>", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/")
  const demo = page.locator('[data-example="ball"]')
  await expect(demo).toBeVisible()
  // Activate the live editor, then open a new line under `v = 20`.
  await demo.locator(".np-paper:visible p").nth(3).click()
  const paper = demo.locator('.np-paper[contenteditable="true"]')
  await expect(paper).toBeVisible()
  await paper.locator("p").nth(3).click()
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("v")
  const p = paper.locator("p").nth(4)
  await expect(p.locator(".np-active-notation mi.np-var")).toHaveText("v")
  const before = await p.evaluate((el) => ({
    fontSize: parseFloat(getComputedStyle(el).fontSize),
    height: el.getBoundingClientRect().height,
  }))

  await page.keyboard.type(" =")
  await page.waitForTimeout(250)
  await expect(p.locator(".np-answer-error")).toHaveCount(0)
  await expect(p.locator(".np-active-notation mi.np-var")).toHaveText("v")
  const during = await p.evaluate((el) => ({
    fontSize: parseFloat(getComputedStyle(el).fontSize),
    height: el.getBoundingClientRect().height,
  }))
  expect(during.fontSize).toBeCloseTo(before.fontSize, 1)
  expect(during.height).toBeCloseTo(before.height, 1)

  // Even if the user leaves `v =` abandoned, the error must not blow up the line's font size.
  await paper.locator("p").nth(1).click()
  await expect(p.locator(".np-answer-error")).toBeVisible()
  const errored = await p.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(errored).toBeCloseTo(before.fontSize, 1)
})

test("typing + inside a structured formula keeps notation with an empty slot and suppresses premature errors", async ({
  page,
}) => {
  await blankNotebook(page)
  await page.keyboard.type("L = 1 m")
  await page.keyboard.press("Enter")
  await page.keyboard.type("g = 9.81 m/s^2")
  await page.keyboard.press("Enter")
  await page.keyboard.type("T = 2 * pi * sqrt(L*48 / g) =>")
  await expect(line(page, 2).locator(".np-answer-value")).toContainText("13.8984 s")

  // Place caret right after `48` and type ` +` — mid-way to `+ 2`.
  await line(page, 2).evaluate((el) => {
    const ed = (el.closest(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    const text: string = ed.state.doc.child(2).textContent
    const pos = start + text.indexOf("48") + 2
    ed.commands.setTextSelection(pos)
    ed.commands.focus()
  })
  await page.keyboard.type(" +")
  await page.waitForTimeout(250)

  // Stays projected with an empty operand slot and shows NO premature syntax error.
  await expect(line(page, 2).locator(".np-answer-error")).toHaveCount(0)
  await expect(line(page, 2).locator(".np-active-notation .np-notation-hole")).toBeVisible()
  await expect(line(page, 2).locator(".np-active-notation msqrt")).toBeVisible()

  // Moving the caret away while still incomplete DOES surface the syntax error honestly.
  await page.keyboard.press("End")
  await expect(line(page, 2).locator(".np-answer-error")).toBeVisible()
})

test("typing =, +, or extra spaces keeps flat and structured formulas rendered without snapping to raw text", async ({
  page,
}) => {
  await blankNotebook(page)
  await page.keyboard.type("L =")
  await expect(line(page, 0).locator(".np-active-notation .np-notation-hole")).toBeVisible()
  await expect(line(page, 0).locator(".np-answer-error")).toHaveCount(0)

  await page.keyboard.type(" 1 +")
  await expect(line(page, 0).locator(".np-active-notation .np-notation-hole")).toBeVisible()
  await expect(line(page, 0).locator(".np-answer-error")).toHaveCount(0)

  await page.keyboard.type(" 2")
  await expect(line(page, 0).locator(".np-active-notation")).toBeVisible()
  await page.keyboard.press("Enter")

  await page.keyboard.type("2 * pi =>")
  await expect(line(page, 1).locator(".np-active-notation")).toBeVisible()
  // Pressing Space right after `2` puts the caret in whitespace between `2` and `*` —
  // the formula must stay rendered rather than flashing to raw monospace.
  await line(page, 1).evaluate((el) => {
    const ed = (el.closest(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    ed.commands.setTextSelection(start + 1)
    ed.commands.focus()
  })
  await page.keyboard.type(" ")
  await expect(line(page, 1).locator(".np-active-notation")).toBeVisible()
})

test("horizontal arrows and backspace traverse sqrt cleanly without exploding to raw text", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("L = 1 m")
  await page.keyboard.press("Enter")
  await page.keyboard.type("g = 9.81 m/s^2")
  await page.keyboard.press("Enter")
  const formula = "T = 2 * pi * sqrt(L / g) =>"
  await page.keyboard.type(formula)
  const p = line(page, 2)
  await expect(p.locator(".np-active-notation msqrt")).toBeVisible()

  // Place caret at index 0 of line 2 and walk all the way past `)` using ArrowRight,
  // then all the way back using ArrowLeft. Every step must stay rendered.
  await p.evaluate((el) => {
    const ed = (el.closest(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    ed.commands.setTextSelection(start)
    ed.commands.focus()
  })

  const caretOffset = () =>
    p.evaluate((el) => {
      const ed = (el.closest(".np-paper") as any).editor
      const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
      return ed.state.selection.from - start
    })

  const rightEdge = formula.indexOf(")") + 1
  for (let i = 0; i < 20; i++) {
    const off = await caretOffset()
    if (off >= rightEdge) break
    await page.keyboard.press("ArrowRight")
    await expect(p.locator(".np-active-notation")).toBeVisible()
  }
  expect(await caretOffset()).toBe(rightEdge)

  // Backspace right after `sqrt(L / g)|` selects the whole radical instead of deleting only `)`.
  await page.keyboard.press("Backspace")
  const selected = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
  })
  expect(selected).toBe("sqrt(L / g)")
  await expect(p.locator(".np-active-notation msqrt.np-notation-selected")).toBeVisible()

  // Walk back from rightEdge to index 0 using ArrowLeft: stays rendered the entire way.
  await p.evaluate((_el, off) => {
    const ed = (document.querySelector(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    ed.commands.setTextSelection(start + off)
    ed.commands.focus()
  }, rightEdge)
  for (let i = 0; i < 20; i++) {
    const off = await caretOffset()
    if (off <= 0) break
    await page.keyboard.press("ArrowLeft")
    await expect(p.locator(".np-active-notation")).toBeVisible()
  }
  expect(await caretOffset()).toBe(0)

  // Backspace at the start of the radicand (`sqrt(|L / g)`) unwraps `sqrt(...)` cleanly.
  const radicandStart = formula.indexOf("L")
  await p.evaluate((_el, off) => {
    const ed = (document.querySelector(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    ed.commands.setTextSelection(start + off)
    ed.commands.focus()
  }, radicandStart)
  await page.keyboard.press("Backspace")
  expect(await lineSource(page, 2)).toBe("T = 2 * pi * L / g =>")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await lineSource(page, 2)).toBe(formula)
})

test("left-gutter source toggle flips only the active line to raw text and re-renders on toggle or line leave", async ({
  page,
}) => {
  await blankNotebook(page)
  await page.keyboard.type("x = 8")
  await page.keyboard.press("Enter")
  await page.keyboard.type("sqrt(x) =>")
  const p = line(page, 1)
  await expect(p.locator(".np-active-notation msqrt")).toBeVisible()

  const toggle = p.locator(".np-line-source-toggle")
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute("aria-pressed", "false")

  // Flip just this line to raw source; line 0 stays rendered and editor stays focused.
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await expect(p).toHaveClass(/np-line-source-edit/)
  await expect(p.locator(".np-active-notation")).toHaveCount(0)
  await expect(line(page, 0).locator(".np-typeset")).toBeVisible()

  // Edit `sqrt` -> `cbrt` directly in raw text.
  await p.evaluate((el) => {
    const ed = (el.closest(".np-paper") as any).editor
    const start = ed.state.doc.resolve(ed.state.doc.content.size - 1).start(1)
    ed.commands.setTextSelection({ from: start, to: start + 4 })
    ed.commands.focus()
  })
  await page.keyboard.type("cbrt")
  expect(await lineSource(page, 1)).toBe("cbrt(x) =>")
  await expect(p.locator(".np-answer-value")).toHaveText("2", { timeout: 10000 })

  // Clicking the toggle again restores rendered notation immediately.
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await expect(p.locator(".np-active-notation mroot")).toBeVisible()

  // Flipping to raw source and moving to another line automatically returns the line to rendered math.
  await toggle.click()
  await expect(p).toHaveClass(/np-line-source-edit/)
  await line(page, 0).click()
  await expect(p).not.toHaveClass(/np-line-source-edit/)
  await expect(p.locator(".np-typeset mroot")).toBeVisible()
})
