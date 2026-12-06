import { expect, test } from "@playwright/test"

for (const notation of ["on", "off"])
  test(`scrubbing keeps answers and expanded working in place (notation ${notation})`, async ({ page }, testInfo) => {
    await page.addInitScript((notation) => localStorage.setItem("mathpad.typeset", notation), notation)
    await page.addInitScript(() => {
      const Original = window.Worker
      ;(window as any).Worker = class extends Original {
        set onmessage(listener: ((event: MessageEvent) => void) | null) {
          super.onmessage = (event) => {
            if ((window as any).holdMath) (window as any).releaseMath = () => listener?.call(this, event)
            else listener?.call(this, event)
          }
        }
      }
    })
    await page.goto("/app#new")
    const editor = page.locator(".np-paper[contenteditable]")
    await expect(editor).toBeVisible()
    await editor.evaluate((el) =>
      (el as any).editor.commands.setContent({
        type: "doc",
        content: ["x = 6", "x * 7 =>", "// Keep this line steady"].map((text) => ({
          type: "paragraph",
          content: [{ type: "text", text }],
        })),
      }),
    )
    const rendered = notation === "on"
    const answer = page.locator(".np-answer").first()
    await expect(answer).toContainText("42")
    if (rendered) {
      await answer.click()
      await expect(page.locator(".np-work")).toBeVisible()
    } else {
      // Source view: the compact answer is plain text and no work ever unfolds.
      expect(await answer.evaluate((el) => el.tagName)).toBe("SPAN")
      await expect(page.locator(".np-work")).toHaveCount(0)
    }
    const gap = () =>
      editor.evaluate((el) => {
        const note = [...el.querySelectorAll("p")].find((p) => p.textContent?.includes("Keep this line steady"))!
        return note.getBoundingClientRect().y - el.querySelector(".np-answer")!.getBoundingClientRect().y
      })
    const before = await gap()
    const firstLine = editor.locator("p").first()
    const originalTop = await firstLine.evaluate((el) => el.getBoundingClientRect().top)
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
    expect(await firstLine.evaluate((el) => el.getBoundingClientRect().top)).toBe(originalTop)
    await page.evaluate(() => {
      ;(window as any).holdMath = true
    })
    const number = editor.locator("p").filter({ hasText: "x = 6" }).locator("[data-np-num]:visible")
    const box = (await number.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 6, box.y + box.height / 2)
    await expect.poll(() => page.evaluate(() => typeof (window as any).releaseMath)).toBe("function")
    // The previous result stays put while the recalculation is in flight.
    await expect(answer).toContainText("42")
    await expect(editor).toHaveAttribute("aria-busy", "true")
    if (rendered) {
      await expect(page.locator(".np-work")).toBeVisible()
      await expect(page.locator(".np-work")).toHaveAttribute("inert", "")
    } else {
      await expect(page.locator(".np-work")).toHaveCount(0)
    }
    await expect(editor.locator("p").first().locator("[data-np-num]:visible")).toHaveText("7")
    expect(await gap()).toBeCloseTo(before, 1)
    await page.mouse.up()
    await page.evaluate(() => {
      ;(window as any).holdMath = false
      ;(window as any).releaseMath()
    })
    await expect(answer).toContainText("49")
    await expect(editor).not.toHaveAttribute("aria-busy", "true")
    if (rendered) {
      await expect(page.locator(".np-work")).toContainText(/7\s*×\s*7/)
      await expect(page.locator(".np-work")).not.toHaveAttribute("inert", "")
      await expect(page.locator(".np-work")).toHaveCSS("animation-name", "none")
    } else {
      await expect(page.locator(".np-work")).toHaveCount(0)
    }
    await page.screenshot({ path: testInfo.outputPath("scrubbing.png") })
  })

test("double-clicking a grouped literal selects and restores its whole spelling", async ({ page }) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate((el) =>
    (el as any).editor.commands.setContent({
      type: "doc",
      content: ["x = 1_000 * 2 =>"].map((text) => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      })),
    }),
  )
  await expect(page.locator(".np-answer-value")).toHaveText("2,000")
  // Activate the line, then the projected number renders its exact grouped
  // spelling as one token.
  await page.locator(".np-paper > p").first().click()
  const token = page.locator(".np-active-notation mn").filter({ hasText: "1_000" }).first()
  await expect(token).toBeVisible()
  // A real double-click selects the whole literal — underscores included.
  await token.dblclick()
  await expect(page.locator(".np-notation-selected")).toHaveText("1_000")
  await page.keyboard.type("5")
  const source = () => page.evaluate(() => (document.querySelector(".np-paper") as any).editor.state.doc.textContent)
  expect(await source()).toBe("x = 5 * 2 =>")
  await expect(page.locator(".np-answer-value")).toHaveText("10")
  await page.keyboard.press("ControlOrMeta+z")
  expect(await source()).toBe("x = 1_000 * 2 =>")
  await expect(page.locator(".np-answer-value")).toHaveText("2,000")
})
