import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"

test("typing keeps previous answers and work visible until the worker catches up", async ({ page }) => {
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
  await editor.evaluate((el) =>
    (el as any).editor.commands.setContent({
      type: "doc",
      content: ["x = 6", "x * 7 =>", "// Notes"].map((text) => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      })),
    }),
  )
  const answer = editor.locator("button.np-answer")
  const work = editor.locator(".np-work")
  await expect(answer).toContainText("42")
  await answer.click()
  await expect(work).toContainText(/6\s*×\s*7/)
  const note = editor.locator("p").filter({ hasText: "// Notes" })
  await page.evaluate(() => {
    ;(window as any).holdMath = true
  })
  await note.click()
  await page.keyboard.press("End")
  await page.evaluate(() => document.fonts.ready)
  const gap = () =>
    editor.evaluate(
      (el) =>
        el.querySelector("p.np-note")!.getBoundingClientRect().y -
        el.querySelector("button.np-answer")!.getBoundingClientRect().y,
    )
  const before = await gap()
  await page.keyboard.type("!")
  await expect.poll(() => page.evaluate(() => typeof (window as any).releaseMath)).toBe("function")
  await expect(answer).toContainText("42")
  await expect(work).toContainText(/6\s*×\s*7/)
  await expect(answer).toHaveAttribute("inert", "")
  await expect(work).toHaveAttribute("inert", "")
  expect(await gap()).toBeCloseTo(before, 1)
  await page.evaluate(() => {
    ;(window as any).holdMath = false
    ;(window as any).releaseMath()
  })
  await expect(editor).not.toHaveAttribute("aria-busy", "true")
  await expect(work).toHaveCSS("animation-name", "none")

  await page.evaluate(() => {
    ;(window as any).holdMath = true
    ;(window as any).releaseMath = undefined
  })
  await editor.evaluate((el) => {
    const editor = (el as any).editor
    editor.view.dispatch(editor.state.tr.insertText("8", 5, 6))
  })
  await expect.poll(() => page.evaluate(() => typeof (window as any).releaseMath)).toBe("function")
  await expect(answer).toContainText("42")
  await expect(work).toContainText(/6\s*×\s*7/)
  await expect(editor.locator("p").first().locator("[data-np-num]:visible")).toHaveText("8")
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  let downloaded = false
  const download = page.waitForEvent("download").then((item) => {
    downloaded = true
    return item
  })
  await page.getByRole("menuitem", { name: "Download as text" }).click()
  await page.waitForTimeout(200)
  expect(downloaded).toBe(false)
  await page.evaluate(() => {
    ;(window as any).holdMath = false
    ;(window as any).releaseMath()
  })
  await expect(answer).toContainText("56")
  await expect(work).toContainText(/8\s*×\s*7/)
  await expect(work).toHaveCSS("animation-name", "none")
  expect(readFileSync((await (await download).path())!, "utf8")).toContain("x * 7 => 56")
})
