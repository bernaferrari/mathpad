import { expect, test, type Page } from "@playwright/test"

async function photoIds(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("mathpad", 1)
        open.onsuccess = () => {
          const database = open.result
          const request = database.transaction("images").objectStore("images").getAllKeys()
          request.onsuccess = () => {
            resolve(request.result.map(String))
            database.close()
          }
          request.onerror = () => reject(request.error)
        }
      }),
  )
}

test("photo cleanup preserves open-tab drafts and collects orphans between sessions", async ({ page, context }) => {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper")).toBeVisible()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("mathpad", 1)
        open.onsuccess = () => {
          const database = open.result
          const transaction = database.transaction("images", "readwrite")
          transaction.objectStore("images").put(new Blob(["orphan"], { type: "image/png" }), "orphan")
          transaction.objectStore("images").put(new Blob(["keep"], { type: "image/png" }), "keep")
          transaction.oncomplete = () => {
            database.close()
            resolve()
          }
        }
      }),
  )
  await page.locator(".np-paper").evaluate((element) =>
    (element as any).editor.commands.setContent({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "![photo](local:keep)" }] }],
    }),
  )
  await expect(page.getByText("Saving…", { exact: true })).toHaveCount(0)
  await page.waitForTimeout(600)
  const other = await context.newPage()
  await other.goto("/app")
  await expect(other.locator(".np-paper")).toBeVisible()
  expect(await photoIds(other)).toContain("orphan")
  await page.close()
  await other.goto("/")
  await other.goto("/app")
  await expect(other.locator(".np-paper")).toBeVisible()
  expect(await photoIds(other)).toEqual(["keep"])
})

test("a shared point-style notebook calculates correctly in a comma-style browser", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(() => localStorage.setItem("mathpad.decimal", ","))
  const payload =
    "0" + Buffer.from(JSON.stringify({ t: "Shared sum", x: "sum([1,2]) =>", d: "." })).toString("base64url")
  await page.goto(`/app#nb=${payload}`)
  await expect(page.locator(".np-answer-value")).toHaveText("3")
  await page.reload()
  await expect(page.locator(".np-answer-value")).toHaveText("3")
})
