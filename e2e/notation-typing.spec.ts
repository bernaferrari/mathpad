import { expect, test } from "@playwright/test"
import { blankNotebook, line, lineSource } from "./support/notation"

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
