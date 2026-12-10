import { expect, test } from "@playwright/test"
import { blankNotebook, line, lineSource, docText } from "./support/notation"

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
