import { expect, test, type Page } from "@playwright/test"

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}

const docText = (page: Page) =>
  page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.textContent)

test("editing one number shows Input and Answer changes inside opened work", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("qty = 2")
  await page.keyboard.press("Enter")
  await page.keyboard.type("qty * 4 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("8")

  // Replace the 2 with a 3: one numeric token on the first line.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 7, to: 8 }) // the digit 2 in "qty = 2"
    ed.commands.focus()
  })
  await page.keyboard.type("3")
  await expect(page.locator(".np-answer-value").first()).toHaveText("12")
  expect(await docText(page)).toContain("qty = 3")

  // Opening the downstream work says what changed — quiet text, not a banner.
  await page.locator("[data-np-answer]").first().click()
  const work = page.locator(".np-work").first()
  await expect(work).toBeVisible()
  const change = work.locator(".np-work-change")
  await expect(change).toHaveCount(1)
  await expect(change).toHaveText("Input: 2 → 3 · Answer: 8 → 12")
  // The work itself still shows the new mathematics, not the old answer.
  await expect(work).toContainText("12")

  // Toggling closed and open keeps the comparison.
  await page.locator("[data-np-answer]").first().click()
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work .np-work-change").first()).toHaveText("Input: 2 → 3 · Answer: 8 → 12")
})

test("no comparison for unrelated edits, no-ops, or after reload", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("qty = 2")
  await page.keyboard.press("Enter")
  await page.keyboard.type("qty * 4 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("8")

  // Editing the other line drops the evidence: no comparison appears.
  await page.keyboard.press("End")
  await page.keyboard.type(" ")
  await page.keyboard.press("Backspace")
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  await expect(page.locator(".np-work-change")).toHaveCount(0)
  await page.locator("[data-np-answer]").first().click()

  // A rename (identifier edit) is not a numeric input change.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 1, to: 2 }) // the q in "qty = 2"
    ed.commands.focus()
  })
  await page.keyboard.type("q")
  await expect(page.locator(".np-answer-value").first()).toHaveText("8")
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work-change")).toHaveCount(0)

  // Reload: nothing is persisted — no comparison on initial load.
  await page.reload()
  await page.locator(".np-paper").click()
  await expect(page.locator(".np-answer-value").first()).toHaveText("8", { timeout: 15000 })
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  await expect(page.locator(".np-work-change")).toHaveCount(0)
})

test("numeric edit on the answer line itself compares its own answer", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("1 + 1/(1 + 1/(1 + 1/(1 + 1/2))) =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("1.625")
  // Select the innermost digit 2 and replace it with 3.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    const text = ed.state.doc.textContent
    const i = text.indexOf("1/2") + 2 // the digit itself
    ed.commands.setTextSelection({ from: i + 1, to: i + 2 })
  })
  await page.keyboard.type("3")
  expect(await docText(page)).toBe("1 + 1/(1 + 1/(1 + 1/(1 + 1/3))) =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("1.6364")
  await page.locator("[data-np-answer]").first().click()
  const change = page.locator(".np-work .np-work-change").first()
  await expect(change).toHaveText("Input: 2 → 3 · Answer: 1.625 → 1.6364")
  // The work itself contains the new value.
  await expect(page.locator(".np-work").first()).toContainText("1.6364")
})

test("an already-open panel receives the fresh comparison, including appended digits", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("qty = 2")
  await page.keyboard.press("Enter")
  await page.keyboard.type("qty * 4 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("8")
  // Open the work BEFORE the edit.
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  // Append a digit: 2 becomes 20 — not a replacement, an insertion.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection(8) // right after the 2 in "qty = 2"
    ed.commands.focus()
  })
  // Dispatch both edits before the worker can settle the intermediate 20.
  await page.locator(".np-paper").evaluate((el) => {
    const editor = (el as HTMLElement & { editor: import("@tiptap/core").Editor }).editor
    editor.commands.insertContent("0")
    editor.commands.insertContent("0")
  })
  await expect(page.locator(".np-answer-value").first()).toHaveText("800")
  // The already-open panel shows the fresh comparison without a reopen.
  await expect(page.locator(".np-work .np-work-change").first()).toHaveText("Input: 2 → 200 · Answer: 8 → 800", {
    timeout: 10000,
  })
})

test("identifier digits and unchanged answers never produce a comparison", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("v2 = 5")
  await page.keyboard.press("Enter")
  await page.keyboard.type("v2 * 2 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("10")
  // Renaming v2 to v3 is not a numeric input edit — even though 2 and 3 are digits.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 2, to: 3 }) // the 2 in v2
    ed.commands.focus()
  })
  await page.keyboard.type("3")
  await expect(page.locator(".np-answer-value").first()).toContainText("isn’t defined", { timeout: 10000 })

  // An edit whose answer does not change shows nothing.
  await blankNotebook(page)
  await page.keyboard.type("2*0 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("0")
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 1, to: 2 })
    ed.commands.focus()
  })
  await page.keyboard.type("3")
  await expect(page.locator(".np-answer-value").first()).toHaveText("0")
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  await expect(page.locator(".np-work-change")).toHaveCount(0)
})

test("a scrubbed number compares the drag's origin with its final value", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("qty = 2")
  await page.keyboard.press("Enter")
  await page.keyboard.type("qty * 4 =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("8")
  await page.keyboard.press("Escape")
  // Drag the inactive 2 rightward: a scrub gesture.
  const num = page.locator(".np-paper > p").first().locator(".np-typeset .np-num").first()
  const box = await num.boundingBox()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 60, box!.y + box!.height / 2, { steps: 8 })
  await page.mouse.up()
  const answer = page.locator(".np-answer-value").first()
  await expect.poll(async () => answer.textContent()).not.toBe("8")
  await page.locator("[data-np-answer]").first().click()
  const change = page.locator(".np-work .np-work-change").first()
  await expect(change).toContainText("Input: 2 → ", { timeout: 10000 })
  await expect(change).toContainText("Answer: 8 → ")
})

test("incompatible dimensions produce no comparison", async ({ page }) => {
  await blankNotebook(page)
  // 1 m^qty is a length at qty = 1 and an area at qty = 2 — verified engine
  // quantities — and a changed dimension is no numeric comparison.
  await page.keyboard.type("qty = 1")
  await page.keyboard.press("Enter")
  await page.keyboard.type("1 m^qty =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("1 m")
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 7, to: 8 }) // the digit 1 in "qty = 1"
    ed.commands.focus()
  })
  await page.keyboard.type("2")
  await expect(page.locator(".np-answer-value").first()).toHaveText("1 m²")
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  await expect(page.locator(".np-work-change")).toHaveCount(0)
})

test("a converted number compares across the edit", async ({ page }) => {
  await blankNotebook(page)
  // `qty m in cm` is a number carrying a unit, not a quantity object — the
  // comparison must still recognise both sides as lengths.
  await page.keyboard.type("qty = 1")
  await page.keyboard.press("Enter")
  await page.keyboard.type("qty m in cm =>")
  await expect(page.locator(".np-answer-value").first()).toHaveText("100 cm")
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.setTextSelection({ from: 7, to: 8 })
    ed.commands.focus()
  })
  await page.keyboard.type("2")
  await expect(page.locator(".np-answer-value").first()).toHaveText("200 cm")
  await page.locator("[data-np-answer]").first().click()
  await expect(page.locator(".np-work").first()).toBeVisible()
  await expect(page.locator(".np-work-change")).toHaveText("Input: 1 → 2 · Answer: 100 cm → 200 cm")
})

test("scrubbing 2 in pendulum with expanded work keeps step columns steady (no left/right flash)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  const paper = demo.locator(".np-paper")
  await expect(paper.locator(".np-answer-value").first()).toContainText("2.0061 s", { timeout: 15000 })

  // Expand the work on `T = 2 * pi * sqrt(L / g) =>`.
  await paper.locator("[data-np-answer]").first().click()
  const work = paper.locator(".np-work").first()
  await expect(work).toBeVisible()

  const baselineX = (await work.locator(".np-work-rhs").first().boundingBox())!.x

  // Scrub the `2` in `T = 2 * pi * sqrt(L / g) =>` to the right while work stays open.
  const two = paper.locator("p").nth(6).locator(".np-typeset .np-num").first()
  await expect(two).toHaveText("2")
  const box = (await two.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  const observedX: number[] = []
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(box.x + box.width / 2 + i * 24, box.y + box.height / 2, { steps: 3 })
    const rhsBox = await work.locator(".np-work-rhs").first().boundingBox()
    if (rhsBox) observedX.push(rhsBox.x)
  }
  await page.mouse.up()

  await expect(work.locator(".np-work-change")).toBeVisible()
  const finalX = (await work.locator(".np-work-rhs").first().boundingBox())!.x
  observedX.push(finalX)

  // Every sample during and after the scrub must keep `.np-work-rhs` horizontally steady
  // (no column-1 expansion/collapse flashing left and right).
  for (const x of observedX) {
    expect(Math.abs(x - baselineX)).toBeLessThan(8)
  }
})
