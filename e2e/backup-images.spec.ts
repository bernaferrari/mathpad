import { expect, test, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"
import path from "node:path"

const fixture = (name: string) => path.join(__dirname, "fixtures", name)

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}

async function addImage(page: Page) {
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (await chooser).setFiles(fixture("triangle.png"))
  await expect(page.locator(".np-image img")).toBeVisible()
}

test("add a photo: stored on the device, shown in place, editable as a line", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("# Homework photo")
  await addImage(page)
  const img = page.locator(".np-image img")
  expect(await img.getAttribute("src")).toMatch(/^blob:/)
  // The Markdown line is hidden while the picture shows; clicking reveals it.
  await page.locator(".np-image").click()
  await expect(page.locator(".np-paper > p", { hasText: "![triangle](local:" })).toBeVisible()
})

test("leaving a notebook releases its image object URL", async ({ page }) => {
  await blankNotebook(page)
  await page.evaluate(() => {
    const revoke = URL.revokeObjectURL.bind(URL)
    ;(window as any).revokedPhotos = []
    URL.revokeObjectURL = (url) => {
      ;(window as any).revokedPhotos.push(url)
      revoke(url)
    }
  })
  await addImage(page)
  const url = await page.locator(".np-image img").getAttribute("src")
  await page.getByRole("button", { name: "New notebook", exact: true }).click()
  await expect.poll(() => page.evaluate((url) => (window as any).revokedPhotos.includes(url), url)).toBe(true)
})

test("back up, then restore everything — images included — in a fresh browser", async ({ page, browser }) => {
  await blankNotebook(page)
  await page.keyboard.type("# Physics lab")
  await page.keyboard.press("Enter")
  await page.keyboard.type("g = 9.81")
  await addImage(page)
  await page.waitForTimeout(600) // autosave

  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: "Back up all notebooks" }).click()
  const file = await (await download).path()
  const backup = JSON.parse(readFileSync(file!, "utf8"))
  expect(backup.app).toBe("mathpad")
  expect(backup.notebooks.some((n: any) => n.text.includes("g = 9.81"))).toBe(true)
  expect(Object.keys(backup.images)).toHaveLength(1)
  await expect(page.getByRole("button", { name: /Backed up/ })).toBeVisible()

  // A brand-new browser (a new laptop, a cleared Safari): restore.
  const fresh = await browser.newContext()
  const other = await fresh.newPage()
  await other.goto("/app")
  await expect(other.locator(".np-paper")).toBeVisible()
  const chooser = other.waitForEvent("filechooser")
  await other.getByRole("button", { name: /Notebook backups/ }).click()
  await other.getByRole("menuitem", { name: /Import a backup/ }).click()
  await (await chooser).setFiles(file!)
  await expect(other.getByText(/notebooks? added/)).toBeVisible()
  await expect(other.locator(".np-paper")).toContainText("g = 9.81")
  await expect(other.locator(".np-image img")).toBeVisible()

  // Importing the same file again adds nothing.
  const again = other.waitForEvent("filechooser")
  await other.getByRole("button", { name: /Notebook backups/ }).click()
  await other.getByRole("menuitem", { name: /Import a backup/ }).click()
  await (await again).setFiles(file!)
  await expect(other.getByText(/0 notebooks added · \d+ already here/)).toBeVisible()
  await fresh.close()
})

test("a markdown file imports as a notebook that computes", async ({ page }) => {
  await page.goto("/app")
  await expect(page.locator(".np-paper")).toBeVisible()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /Notebook backups/ }).click()
  await page.getByRole("menuitem", { name: /Import a backup/ }).click()
  await (await chooser).setFiles(fixture("lab-notes.md"))
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lab notes")
  await expect(page.locator(".np-answer-value")).toHaveText("19.62")
})

test("web images don't load until the student asks", async ({ page }) => {
  const outside: string[] = []
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost")) outside.push(r.url())
  })
  await page.route("https://images.example.org/**", (route) =>
    route.fulfill({ contentType: "image/png", body: readFileSync(fixture("triangle.png")) }),
  )
  await page.goto("/app#new")
  await page.locator(".np-paper").evaluate((el) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: ["![chart](https://images.example.org/chart.png)", "after = 1"].map((t) => ({
        type: "paragraph",
        content: [{ type: "text", text: t }],
      })),
    })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  })
  const load = page.getByRole("button", { name: "Load image from images.example.org" })
  await expect(load).toBeVisible()
  await page.waitForTimeout(500)
  expect(outside).toEqual([])
  await load.click()
  await expect(page.locator(".np-image img")).toBeVisible()
  expect(outside.some((u) => u.includes("images.example.org"))).toBe(true)
})

test("restore keeps both decimal interpretations and identifies a damaged record", async ({ page }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  const picker = page.locator('input[type="file"][accept*=".md"]').first()
  const original = {
    id: "lab",
    title: "Lab",
    text: "# Lab\nsum([1,2]) =>",
    decimal: ".",
    updatedAt: "2026-12-01T00:00:00Z",
  }
  const upload = (notebooks: (typeof original)[]) =>
    picker.setInputFiles({
      name: "lab.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ app: "mathpad", version: 1, notebooks, images: {} })),
    })
  await upload([original])
  await expect(page.locator(".np-paper .np-answer-value")).toHaveText("3")
  const changed = { ...original, decimal: "," }
  await upload([changed, { ...original, id: "bad", title: "Field notes", updatedAt: "invalid" }])
  await expect(page.locator(".np-paper .np-answer-value")).toHaveText("1.2")
  await expect(page.getByText(/Check #2 “Field notes” in the original backup/)).toBeVisible()
  await upload([changed])
  await expect(page.getByText("0 notebooks added · 1 already here")).toBeVisible()
})
