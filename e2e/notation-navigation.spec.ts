import { expect, test } from "@playwright/test"
import { blankNotebook, line, lineSource, popup, docText } from "./support/notation"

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
