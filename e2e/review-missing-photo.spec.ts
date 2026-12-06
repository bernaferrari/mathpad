import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"
import path from "node:path"

async function seedUnrelatedPhoto(page: Page) {
  const bytes = [...readFileSync(path.join(__dirname, "fixtures", "triangle.png"))]
  await page.evaluate(async (bytes) => {
    const request = indexedDB.open("mathpad", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction("images", "readwrite")
    tx.objectStore("images").add(new Blob([new Uint8Array(bytes)], { type: "image/png" }), "photo")
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  }, bytes)
}

test("a missing backup photo never displays an unrelated existing photo", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await seedUnrelatedPhoto(page)
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: /Import a backup/ }).click()
  const backup = {
    app: "mathpad",
    version: 1,
    notebooks: [
      {
        decimal: ".",
        updatedAt: "2026-10-01T00:00:00.000Z",
        id: "restored",
        title: "Restored",
        text: "# Restored missing\n![original](local:photo)",
      },
    ],
    images: {},
    missingImages: ["photo"],
  }
  const file = { name: "missing.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) }
  await (await chooser).setFiles(file)
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toContainText("Restored missing")
  await expect(page.locator(".np-image-missing")).toContainText("wasn't included")
  await expect(page.locator(".np-image img")).toHaveCount(0)
  expect(await editor.evaluate((el) => (el as any).editor.getText())).toContain("missing:photo")

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const downloaded = await download
  const exported = JSON.parse(readFileSync((await downloaded.path())!, "utf8"))
  expect(exported.missingImages).toContain("photo")
  expect(exported.images.photo).toBeUndefined()

  const again = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: /Import a backup/ }).click()
  await (await again).setFiles(file)
  await expect(page.getByText(/0 notebooks added · \d+ already here/)).toBeVisible()
})

test("a shared link cannot attach an unrelated local photo with the same id", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
  await seedUnrelatedPhoto(page)
  const payload =
    "0" +
    Buffer.from(JSON.stringify({ t: "Shared", d: ".", x: "# Shared\n![photo](local:photo)" })).toString("base64url")
  await page.goto(`/app#nb=${payload}`)
  await expect(page.locator(".np-image-missing")).toContainText("wasn't included")
  await expect(page.locator(".np-image img")).toHaveCount(0)
})

test("importing a photo cannot attach it to an existing notebook's missing photo", async ({ page }) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate((el) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: ["# Original notebook", "![old](local:photo)"].map((text) => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      })),
    })
    editor.commands.setTextSelection(1)
  })
  await expect(page.locator(".np-image-missing")).toContainText("isn’t on this device")
  const backup = {
    app: "mathpad",
    version: 1,
    notebooks: [
      {
        decimal: ".",
        updatedAt: "2026-10-01T00:00:00.000Z",
        id: "imported",
        title: "Imported",
        text: "# Imported notebook\n![new](local:photo)",
      },
    ],
    images: {
      photo: {
        type: "image/png",
        data: readFileSync(path.join(__dirname, "fixtures", "triangle.png")).toString("base64"),
      },
    },
  }
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: /Import a backup/ }).click()
  await (
    await chooser
  ).setFiles({ name: "photo.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(editor).toContainText("Imported notebook")
  await expect(page.locator(".np-image img")).toBeVisible()
  await page.getByRole("navigation", { name: "Notebooks" }).getByText("Original notebook", { exact: true }).click()
  await expect(page.locator(".np-image img")).toHaveCount(0)
  await expect(page.locator(".np-image-missing")).toContainText("isn’t on this device")
})
