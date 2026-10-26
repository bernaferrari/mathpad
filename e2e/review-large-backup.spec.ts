import {expect, test} from "@playwright/test"
import {statSync} from "node:fs"

test("a malformed photo does not prevent the notebook from being restored", async ({page}) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: /Notebook backups/}).click()
  await page.getByRole("menuitem", {name: /Import a backup/}).click()
  const backup = {app: "mathpad", version: 1, notebooks: [{id: "restored", title: "Restored", text: "# Restored work\n![photo](local:photo)"}], images: {photo: {type: "image/png", data: "AA="}}}
  await (await chooser).setFiles({name: "partial.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup))})
  await expect(page.locator(".np-paper[contenteditable]")).toContainText("Restored work")
  await expect(page.getByText("Some photos are missing from the backup")).toBeVisible()
})

test("a backup larger than 32 MB restores notebook text and photos", async ({page, browser}) => {
  test.setTimeout(120_000)
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await page.evaluate(async () => {
    const request = indexedDB.open("mathpad", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const transaction = db.transaction("images", "readwrite")
    const blob = new Blob([new Uint8Array(12_600_000)], {type: "image/png"})
    transaction.objectStore("images").add(blob, "largeA")
    transaction.objectStore("images").add(blob, "largeB")
    await new Promise<void>((resolve, reject) => {transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error)})
    db.close()
  })
  await editor.evaluate(el => {
    const editor = (el as any).editor
    editor.commands.setContent({type: "doc", content: ["# Large backup", "![first](local:largeA)", "![second](local:largeB)"].map(text => ({type: "paragraph", content: [{type: "text", text}]}))})
  })
  await expect(page.getByText("Saved in this browser", {exact: true})).toBeVisible()
  const download = page.waitForEvent("download")
  await page.getByRole("button", {name: /Notebook backups/}).click()
  await page.getByRole("menuitem", {name: "Back up all notebooks"}).click()
  const path = await (await download).path()
  expect(statSync(path!).size).toBeGreaterThan(32 * 1024 * 1024)

  const fresh = await browser.newContext()
  try {
    const other = await fresh.newPage()
    await other.goto("/app")
    await expect(other.locator(".np-paper[contenteditable]")).toBeVisible()
    const chooser = other.waitForEvent("filechooser")
    await other.getByRole("button", {name: /Notebook backups/}).click()
    await other.getByRole("menuitem", {name: /Import a backup/}).click()
    await (await chooser).setFiles(path!)
    await expect(other.getByText(/1 notebook added/)).toBeVisible({timeout: 60_000})
    await expect(other.locator(".np-paper[contenteditable]")).toContainText("Large backup")
    const sizes = await other.evaluate(async () => {
      const request = indexedDB.open("mathpad", 1)
      const db: IDBDatabase = await new Promise((resolve, reject) => {request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)})
      const tx = db.transaction("images", "readonly")
      const read = (id: string) => new Promise<number>((resolve, reject) => {
        const req = tx.objectStore("images").get(id)
        req.onsuccess = () => resolve(req.result?.size ?? 0)
        req.onerror = () => reject(req.error)
      })
      const result = await Promise.all([read("largeA"), read("largeB")])
      db.close()
      return result
    })
    expect(sizes).toEqual([12_600_000, 12_600_000])
  } finally { await fresh.close() }
})
