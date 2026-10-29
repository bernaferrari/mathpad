import AxeBuilder from "@axe-core/playwright"
import {expect, test, type Page} from "@playwright/test"

async function openBlank(page: Page) {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
}

async function setLines(page: Page, lines: string[]) {
  await page.locator(".np-paper[contenteditable]").evaluate((el, lines) => {
    const editor = (el as any).editor
    editor.commands.setContent({type: "doc", content: lines.map(text => ({type: "paragraph", ...(text ? {content: [{type: "text", text}]} : {})}))})
  }, lines)
}

test("graph labels and crosshair identify the same sample as the displayed value", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["f(x) = 1000*x"])
  const spark = page.getByRole("button", {name: "Open the graph of f"})
  await expect(spark).toBeVisible()
  await spark.click()
  const graph = page.getByRole("img", {name: "Graph of f"})
  await expect(graph.locator("path")).toHaveCount(1)
  const box = (await graph.boundingBox())!
  // x=0.04 is nearest to the x=0 sample, whose y is 0.
  await page.mouse.move(box.x + box.width * (10.04 / 20), box.y + box.height / 2)
  await expect(page.getByText("f(0) ≈ 0", {exact: true})).toBeVisible()
  await expect(graph.locator("line[stroke-dasharray]")).toHaveAttribute("x1", "160")
})

test("printing restores the previously open work, even when printing throws", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["1+1 =>", "2+2 =>"])
  const answers = page.locator("[data-np-answer]")
  await expect(answers).toHaveCount(2)
  await answers.first().click()
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await page.evaluate(() => {
    window.print = () => { (window as any).printed = true; window.dispatchEvent(new Event("afterprint")) }
  })
  await page.keyboard.press("ControlOrMeta+p")
  await expect.poll(() => page.evaluate(() => (window as any).printed)).toBe(true)
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await expect(answers.nth(1)).toHaveAttribute("aria-expanded", "false")
  await page.evaluate(() => { window.print = () => {throw new Error("Print blocked")} })
  await page.keyboard.press("ControlOrMeta+p")
  await expect(page.getByText("Couldn't open the print dialog. Try again.")).toBeVisible()
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await expect(answers.nth(1)).toHaveAttribute("aria-expanded", "false")
})

test("a photo picker survives an autosave in the same notebook", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["# Before choosing"])
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Before choosing")
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  const pending = await chooser
  // A pending save can finish while the native picker is open. Force that
  // ordering instead of depending on whether file selection beats debounce.
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate(el => (el as any).editor.commands.insertContentAt(3, "Saved "))
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Saved Before choosing")
  await pending.setFiles("e2e/fixtures/triangle.png")
  await expect(page.locator(".np-image img")).toBeVisible()
  await expect(editor).toContainText("# Saved Before choosing")
})

test("a photo picker cannot insert into a different notebook", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["# Notebook A"])
  await expect(page.getByRole("navigation", {name: "Notebooks"}).getByText("Notebook A", {exact: true})).toBeVisible()
  await page.getByRole("button", {name: "New notebook", exact: true}).click()
  await setLines(page, ["# Notebook B"])
  const navigation = page.getByRole("navigation", {name: "Notebooks"})
  await expect(navigation.getByText("Notebook B", {exact: true})).toBeVisible()
  await navigation.getByText("Notebook A", {exact: true}).click()
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Notebook A")
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  const pending = await chooser
  await navigation.getByText("Notebook B", {exact: true}).click()
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Notebook B")
  await pending.setFiles("e2e/fixtures/triangle.png")
  await expect(page.getByText("The notebook changed while choosing the image. Choose it again.")).toBeVisible()
  await expect(page.locator(".np-image")).toHaveCount(0)
})

test("a delayed photo stays with its original line through edits and caret moves", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["FIRST", "SECOND"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate(el => (el as any).editor.commands.setTextSelection(2))
  await page.evaluate(() => {
    const original = window.createImageBitmap
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      await new Promise<void>(resolve => { (window as any).finishPhoto = resolve })
      return (original as any)(...args)
    }) as typeof createImageBitmap
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishPhoto)).toBe("function")
  await editor.evaluate(el => {
    const editor = (el as any).editor
    editor.commands.deleteRange({from: 1, to: 2})
    editor.commands.insertContentAt(0, {type: "paragraph", content: [{type: "text", text: "BEFORE"}]})
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  })
  await page.evaluate(() => (window as any).finishPhoto())
  await expect(page.locator(".np-image img")).toBeVisible()
  const lines = await editor.evaluate(el => {
    const lines: string[] = []
    ;(el as any).editor.state.doc.forEach((node: any) => lines.push(node.textContent))
    return lines
  })
  expect(lines[0]).toBe("BEFORE")
  expect(lines[1]).toBe("IRST")
  expect(lines[2]).toMatch(/^!\[triangle\]\(local:/)
  expect(lines[3]).toBe("SECOND")
})

test("a delayed photo does not attach to another line if its original line was deleted", async ({page}) => {
  await openBlank(page)
  await setLines(page, ["FIRST", "SECOND"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate(el => (el as any).editor.commands.setTextSelection(2))
  await page.evaluate(() => {
    const original = window.createImageBitmap
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      await new Promise<void>(resolve => { (window as any).finishPhoto = resolve })
      return (original as any)(...args)
    }) as typeof createImageBitmap
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishPhoto)).toBe("function")
  await setLines(page, ["SECOND"])
  await page.evaluate(() => (window as any).finishPhoto())
  await expect(page.getByText("The insertion line was removed. Choose the image again at the new location.")).toBeVisible()
  await expect(page.locator(".np-image")).toHaveCount(0)
  const count = await page.evaluate(async () => {
    const open = indexedDB.open("mathpad", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error)})
    const request = db.transaction("images", "readonly").objectStore("images").count()
    const count = await new Promise<number>((resolve, reject) => {request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)})
    db.close()
    return count
  })
  expect(count).toBe(0)
})

test("a failed multi-photo insertion does not leave the earlier photo in storage", async ({page}) => {
  await openBlank(page)
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", {name: "Add an image or photo"}).click()
  await (await chooser).setFiles([
    {name: "good.png", mimeType: "image/png", buffer: (await import("node:fs")).readFileSync("e2e/fixtures/triangle.png")},
    {name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not an image")},
  ])
  await expect(page.getByText(/This photo format can't be verified safely/)).toBeVisible()
  const count = await page.evaluate(async () => {
    const open = indexedDB.open("mathpad", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error)})
    const request = db.transaction("images", "readonly").objectStore("images").count()
    const count = await new Promise<number>((resolve, reject) => {request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)})
    db.close()
    return count
  })
  expect(count).toBe(0)
})

test("image actions are separately accessible and support keyboard activation", async ({page}) => {
  await page.route("https://images.example.org/**", route => route.fulfill({status: 200, contentType: "image/png", path: "e2e/fixtures/triangle.png"}))
  await openBlank(page)
  await setLines(page, ["![chart](https://images.example.org/chart.png)", "after = 1"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate(el => (el as any).editor.commands.setTextSelection((el as any).editor.state.doc.content.size - 1))
  const load = page.getByRole("button", {name: "Load image from images.example.org"})
  await expect(load).toBeVisible()
  const accessibility = await new AxeBuilder({page}).include(".np-image").analyze()
  expect(accessibility.violations).toEqual([])
  await load.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".np-image img")).toBeVisible()
  await expect(page.locator(".np-image-hidden")).toHaveCount(1)
  const edit = page.getByRole("button", {name: "Edit chart source"})
  await edit.focus()
  await page.keyboard.press("Space")
  await expect(page.locator(".np-image-source")).toHaveCount(1)
})
