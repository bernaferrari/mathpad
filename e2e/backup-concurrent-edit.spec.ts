import {expect, test} from "@playwright/test"
import {readFileSync} from "node:fs"

test("a backup warns if edits were made while photos were being read", async ({page}) => {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await editor.evaluate(el => (el as any).editor.commands.setContent({type: "doc", content: [{type: "paragraph", content: [{type: "text", text: "# Before backup"}]}]}))
  const picker = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  await (await picker).setFiles("e2e/fixtures/triangle.png")
  await expect(page.locator(".np-image img")).toBeVisible()
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function(blob) {
      ;(window as any).finishBackupRead = () => read.call(this, blob)
    }
  })
  const download = page.waitForEvent("download")
  await page.getByRole("button", {name: /Notebook backups/}).click()
  await page.getByRole("menuitem", {name: "Back up all notebooks"}).click()
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishBackupRead)).toBe("function")
  await editor.evaluate(el => {
    const editor = (el as any).editor
    editor.commands.insertContentAt(1, "Updated during backup ")
  })
  await page.evaluate(() => (window as any).finishBackupRead())
  const backup = JSON.parse(readFileSync((await (await download).path())!, "utf8"))
  expect(backup.notebooks[0].text).not.toContain("Updated during backup")
  await expect(page.getByText("Changes made during the backup were not included")).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem("mathpad.lastBackup"))).toBeNull()
})
