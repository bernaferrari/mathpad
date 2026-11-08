import {expect, test} from "@playwright/test"
import {readFileSync} from "node:fs"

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

test("old hashed assets are bounded when new assets are cached", async ({page}) => {
  await page.goto("/app")
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  const asset = await page.evaluate(() => performance.getEntriesByType("resource").map(entry => entry.name).find(url => url.includes("/_next/static/") && url.endsWith(".js")))
  expect(asset).toBeTruthy()
  await page.evaluate(async asset => {
    const cache = await caches.open("mathpad-v2")
    for (let i = 0; i < 130; i++) await cache.put(`/_next/static/old-${i}.js`, new Response("old"))
    await fetch(`${asset}?fresh=1`)
  }, asset!)
  await expect.poll(async () => page.evaluate(async () => (await (await caches.open("mathpad-v2")).keys()).filter(request => new URL(request.url).pathname.includes("/_next/static/")).length)).toBeLessThanOrEqual(128)
})

test("restores a photo backup on the first import while offline", async ({page, context}) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  const backup = {app: "mathpad", version: 1, notebooks: [{decimal: ".", updatedAt: "2026-10-01T00:00:00.000Z", id: "offline-import", title: "Offline import", text: "# Offline import\n![photo](local:photo)"}],
    images: {photo: {type: "image/png", data: readFileSync("e2e/fixtures/triangle.png").toString("base64")}}}
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: /Notebook backups/}).click()
  await page.getByRole("menuitem", {name: /Import a backup/}).click()
  await (await chooser).setFiles({name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup))})
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("Offline import")
  await expect(page.locator(".np-image img")).toBeVisible()
})
