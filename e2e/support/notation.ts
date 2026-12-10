import { expect, type Locator, type Page } from "@playwright/test"

// Shared helpers for the live-notation specs (notation*.spec.ts).

export async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
export const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)
/** The line's exact source text — authoritative document bytes, never the projection. */
export const lineSource = (page: Page, n: number) =>
  page.evaluate((i) => (document.querySelector(".np-paper") as any).editor.state.doc.child(i).textContent, n)
export const popup = (page: Page) => page.locator(".np-suggest")

/**
 * The drawn caret is pure paint, absolutely positioned over the token glyphs —
 * never a descendant of the math. Assert it lies over a target element instead:
 * center-x within the target's horizontal span and vertical overlap with it.
 */
export async function expectCaretOver(target: Locator, scope: Locator) {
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
export async function docText(page: Page): Promise<string> {
  return page.evaluate(() => (document.querySelector(".np-paper") as any).editor.getText())
}
