import {expect, test} from "@playwright/test"

test("a first visit prepares the notebook and calculator for an offline reload", async ({page, context}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => {
    const editor = (el as any).editor
    editor.commands.setContent({type: "doc", content: ["# Offline notebook", "6 * 7 =>"].map(text => ({type: "paragraph", content: [{type: "text", text}]}))})
  })
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  await expect(page.getByText("Saved in this browser", {exact: true})).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload({waitUntil: "domcontentloaded"})
  await expect(editor).toContainText("Offline notebook")
  await expect(page.locator(".np-answer-value")).toHaveText("42")
  const download = page.waitForEvent("download", {timeout: 5000})
  await page.getByRole("button", {name: /Notebook backups/}).click()
  await page.getByRole("menuitem", {name: "Back up all notebooks"}).click()
  expect((await download).suggestedFilename()).toMatch(/mathpad-backup-.*\.json/)
})
