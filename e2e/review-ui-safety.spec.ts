import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

async function openBlank(page: Page) {
  await page.goto("/app#new")
  await expect(page.locator(".np-paper[contenteditable]")).toBeVisible()
}

async function setLines(page: Page, lines: string[]) {
  await page.locator(".np-paper[contenteditable]").evaluate((el, lines) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: lines.map((text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) })),
    })
  }, lines)
}

test("graph labels and crosshair identify the same sample as the displayed value", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["f(x) = 1000*x"])
  const spark = page.getByRole("button", { name: "Open the graph of f" })
  await expect(spark).toBeVisible()
  await spark.click()
  const graph = page.getByRole("img", { name: "Graph of f" })
  await expect(graph.locator("path")).toHaveCount(1)
  const box = (await graph.boundingBox())!
  // x=0.04 is nearest to the x=0 sample, whose y is 0.
  await page.mouse.move(box.x + box.width * (10.04 / 20), box.y + box.height / 2)
  await expect(page.getByText("f(0) ≈ 0", { exact: true })).toBeVisible()
  // The graph draws in real pixels: the x = 0 sample sits at the middle of its width.
  const middle = await graph.evaluate((svg) => String((svg as SVGSVGElement).viewBox.baseVal.width / 2))
  await expect(graph.locator("line[stroke-dasharray]")).toHaveAttribute("x1", middle)
})

test("a long notebook prints across pages with readable ink in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await openBlank(page)
  await setLines(page, [
    "# Print review",
    "2 + 2 =>",
    ...Array.from({ length: 55 }, (_, i) => `// Notebook line ${i + 1}`),
  ])
  await page.getByRole("button", { name: /Answer 4/ }).click()
  await page.emulateMedia({ media: "print" })
  const paper = page.getByRole("textbox", { name: "Notebook" })
  await expect(paper).toHaveCSS("color", "rgb(32, 42, 58)")
  const pdf = await page.pdf({ format: "A4" })
  expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1)
})

test("Copy LaTeX reports a denied clipboard write and can be retried", async ({ page }) => {
  await page.addInitScript(() => {
    let denied = true
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          if (denied) {
            denied = false
            throw new DOMException("Denied", "NotAllowedError")
          }
        },
      },
    })
  })
  await openBlank(page)
  await setLines(page, ["2 + 2 =>"])
  await page.getByRole("button", { name: /Answer 4/ }).click()
  const copy = page.getByRole("button", { name: "Copy LaTeX" })
  await copy.click()
  await expect(page.getByText("Couldn’t copy the LaTeX")).toBeVisible()
  await expect(copy).toBeVisible()
  await copy.click()
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible()
})

test("wide exact answers survive the worker and can be reused and exported", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["base = 9007199254740992", "next = base + 1 =>", "next - base =>"])
  await expect(page.locator(".np-answer-value")).toHaveText(["9,007,199,254,740,993", "1"])
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  await page.getByRole("menuitem", { name: "Copy with answers" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("9,007,199,254,740,993")
  const number = page.locator(".np-paper [data-np-num]:visible").first()
  const box = await number.boundingBox()
  if (!box) throw new Error("Expected the first notebook number")
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y)
  await page.mouse.up()
  await expect(page.locator(".np-answer-value")).toHaveText(["9,007,199,254,740,994", "1"])
})

test("reused fractions stay exact, with a clearly marked rounded result in working", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["portion = 1/3", "portion * 2 =>", "near = 0.99999999999999999", "near < 1 =>"])
  const values = page.locator(".np-answer-value")
  await expect(values).toHaveText(["0.6667", "true"])
  await page.getByRole("button", { name: /Answer 0.6667/ }).click()
  const work = page.locator(".np-work")
  const fracs = work.locator("mfrac")
  await expect(fracs.first()).toBeVisible()
  await expect(fracs.filter({ hasText: "1" }).first()).toContainText("3")
  await expect(fracs.filter({ hasText: "2" }).first()).toContainText("3")
  await expect(work.locator(".np-work-lhs").last()).toHaveText("≈")
  await work.getByRole("button", { name: "Copy LaTeX" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("&\\approx 0.6667")

  await setLines(page, ["portion = 1/3", "portion * 2 =>", "near = 1.00000000000000001", "near < 1 =>"])
  await expect(values).toHaveText(["0.6667", "false"])
})

test("stored percentages and perfect roots stay exact in the notebook", async ({ page }) => {
  await openBlank(page)
  await setLines(page, [
    "discount = 30%",
    "discount * 3 - 0.9 =>",
    "portion = sqrt(1/9)",
    "portion > 0.3333333333333333 =>",
    "sqrt((10^100 + 1)^2) - 10^100 =>",
  ])
  await expect(page.locator(".np-answer-value")).toHaveText(["0", "true", "1"])
})

test("π and square roots survive notebook reuse, worked answers, and reload", async ({ page }) => {
  await openBlank(page)
  await setLines(page, [
    "radius = sqrt(2)",
    "turn = 2pi",
    "area(r) = pi * r^2",
    "area(radius) / pi =>",
    "sin(turn / 12) =>",
    "pi * radius =>",
  ])
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveText(["2", "0.5", "4.4429"])
  await page.getByRole("button", { name: /Answer 4.4429/ }).click()
  const work = page.locator(".np-work")
  await expect(work.locator("math").first()).toContainText("π")
  await expect(work.locator("msqrt").first()).toContainText("2")
  await expect(work.locator(".np-work-lhs").last()).toHaveText("≈")
  await work.getByRole("button", { name: "Copy LaTeX" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("\\sqrt{2}")
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
  await page.reload()
  await expect(answers).toHaveText(["2", "0.5", "4.4429"])
})

test("cube roots, e, and logarithms survive reuse and show exact working", async ({ page }) => {
  await openBlank(page)
  await setLines(page, [
    "root = cbrt(2)",
    "growth = e^3",
    "weight = ln(12)",
    "root^3 =>",
    "ln(growth) =>",
    "(weight - ln(3)) / ln(2) =>",
    "2root =>",
  ])
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveText(["2", "3", "2", "2.5198"])
  await page.getByRole("button", { name: /Answer 2.5198/ }).click()
  const work = page.locator(".np-work")
  await expect(work.locator("math").first()).toContainText("2")
  const mroot = work.locator("mroot").first()
  await expect(mroot).toContainText("2")
  await expect(mroot).toContainText("3")
  await expect(work.locator(".np-work-lhs").last()).toHaveText("≈")
  await work.getByRole("button", { name: "Copy LaTeX" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("\\sqrt[3]{2}")
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
  await page.reload()
  await expect(answers).toHaveText(["2", "3", "2", "2.5198"])
})

test("printing restores the previously open work, even when printing throws", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["1+1 =>", "2+2 =>"])
  const answers = page.locator("[data-np-answer]")
  await expect(answers).toHaveCount(2)
  await answers.first().click()
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await page.evaluate(() => {
    window.print = () => {
      ;(window as any).printed = true
      window.dispatchEvent(new Event("afterprint"))
    }
  })
  await page.keyboard.press("ControlOrMeta+p")
  await expect.poll(() => page.evaluate(() => (window as any).printed)).toBe(true)
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await expect(answers.nth(1)).toHaveAttribute("aria-expanded", "false")
  await page.evaluate(() => {
    window.print = () => {
      throw new Error("Print blocked")
    }
  })
  await page.keyboard.press("ControlOrMeta+p")
  await expect(page.getByText("Couldn't open the print dialog. Try again.")).toBeVisible()
  await expect(answers.first()).toHaveAttribute("aria-expanded", "true")
  await expect(answers.nth(1)).toHaveAttribute("aria-expanded", "false")
})

test("a photo picker survives an autosave in the same notebook", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["# Before choosing"])
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Before choosing")
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  const pending = await chooser
  // A pending save can finish while the native picker is open. Force that
  // ordering instead of depending on whether file selection beats debounce.
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate((el) => (el as any).editor.commands.insertContentAt(3, "Saved "))
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved Before choosing")
  await pending.setFiles("e2e/fixtures/triangle.png")
  await expect(page.locator(".np-image img")).toBeVisible()
  await expect(editor).toContainText("# Saved Before choosing")
})

test("a photo picker cannot insert into a different notebook", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["# Notebook A"])
  await expect(
    page.getByRole("navigation", { name: "Notebooks" }).getByText("Notebook A", { exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "New notebook", exact: true }).click()
  await setLines(page, ["# Notebook B"])
  const navigation = page.getByRole("navigation", { name: "Notebooks" })
  await expect(navigation.getByText("Notebook B", { exact: true })).toBeVisible()
  await navigation.getByText("Notebook A", { exact: true }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notebook A")
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  const pending = await chooser
  await navigation.getByText("Notebook B", { exact: true }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notebook B")
  await pending.setFiles("e2e/fixtures/triangle.png")
  await expect(page.getByText("The notebook changed while choosing the image. Choose it again.")).toBeVisible()
  await expect(page.locator(".np-image")).toHaveCount(0)
})

test("a delayed photo stays with its original line through edits and caret moves", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["FIRST", "SECOND"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate((el) => (el as any).editor.commands.setTextSelection(2))
  await page.evaluate(() => {
    const original = window.createImageBitmap
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      await new Promise<void>((resolve) => {
        ;(window as any).finishPhoto = resolve
      })
      return (original as any)(...args)
    }) as typeof createImageBitmap
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishPhoto)).toBe("function")
  await editor.evaluate((el) => {
    const editor = (el as any).editor
    editor.commands.deleteRange({ from: 1, to: 2 })
    editor.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "BEFORE" }] })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  })
  await page.evaluate(() => (window as any).finishPhoto())
  await expect(page.locator(".np-image img")).toBeVisible()
  const lines = await editor.evaluate((el) => {
    const lines: string[] = []
    ;(el as any).editor.state.doc.forEach((node: any) => lines.push(node.textContent))
    return lines
  })
  expect(lines[0]).toBe("BEFORE")
  expect(lines[1]).toBe("IRST")
  expect(lines[2]).toMatch(/^!\[triangle\]\(local:/)
  expect(lines[3]).toBe("SECOND")
})

test("a delayed photo does not attach to another line if its original line was deleted", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["FIRST", "SECOND"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate((el) => (el as any).editor.commands.setTextSelection(2))
  await page.evaluate(() => {
    const original = window.createImageBitmap
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      await new Promise<void>((resolve) => {
        ;(window as any).finishPhoto = resolve
      })
      return (original as any)(...args)
    }) as typeof createImageBitmap
  })
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (await chooser).setFiles("e2e/fixtures/triangle.png")
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishPhoto)).toBe("function")
  await setLines(page, ["SECOND"])
  await page.evaluate(() => (window as any).finishPhoto())
  await expect(
    page.getByText("The insertion line was removed. Choose the image again at the new location."),
  ).toBeVisible()
  await expect(page.locator(".np-image")).toHaveCount(0)
  const count = await page.evaluate(async () => {
    const open = indexedDB.open("mathpad", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const request = db.transaction("images", "readonly").objectStore("images").count()
    const count = await new Promise<number>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return count
  })
  expect(count).toBe(0)
})

test("a failed multi-photo insertion does not leave the earlier photo in storage", async ({ page }) => {
  await openBlank(page)
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add an image or photo" }).click()
  await (
    await chooser
  ).setFiles([
    {
      name: "good.png",
      mimeType: "image/png",
      buffer: (await import("node:fs")).readFileSync("e2e/fixtures/triangle.png"),
    },
    { name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not an image") },
  ])
  await expect(page.getByText(/This photo format can't be verified safely/)).toBeVisible()
  const count = await page.evaluate(async () => {
    const open = indexedDB.open("mathpad", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("images")
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const request = db.transaction("images", "readonly").objectStore("images").count()
    const count = await new Promise<number>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return count
  })
  expect(count).toBe(0)
})

test("image actions are separately accessible and support keyboard activation", async ({ page }) => {
  await page.route("https://images.example.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", path: "e2e/fixtures/triangle.png" }),
  )
  await openBlank(page)
  await setLines(page, ["![chart](https://images.example.org/chart.png)", "after = 1"])
  const editor = page.locator(".np-paper[contenteditable]")
  await editor.evaluate((el) =>
    (el as any).editor.commands.setTextSelection((el as any).editor.state.doc.content.size - 1),
  )
  const load = page.getByRole("button", { name: "Load image from images.example.org" })
  await expect(load).toBeVisible()
  const accessibility = await new AxeBuilder({ page }).include(".np-image").analyze()
  expect(accessibility.violations).toEqual([])
  await load.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator(".np-image img")).toBeVisible()
  await expect(page.locator(".np-image-hidden")).toHaveCount(1)
  const edit = page.getByRole("button", { name: "Edit chart source" })
  await edit.focus()
  await page.keyboard.press("Space")
  await expect(page.locator(".np-image-source")).toHaveCount(1)
})

test("reused approximate values recover missing digits in notebook answers", async ({ page }) => {
  await openBlank(page)
  await setLines(page, ["x = exp(1e-35)", "copy = x", "x = 2", "(copy - 1) / 1e-35 =>", "(1 - cos(1e-30)) / 1e-60 =>"])
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveText(["1", "0.5"])
  await page.getByRole("button", { name: /^Answer 1\./ }).click()
  const work = page.locator(".np-work")
  await expect(work).toContainText("copy")
  await expect(work.locator(".np-work-lhs").last()).toHaveText("≈")
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
  await page.reload()
  await expect(answers).toHaveText(["1", "0.5"])
})

test("exact list entries and determinants survive edits, export, and reload", async ({ page }) => {
  await openBlank(page)
  const lines = [
    "entries = [1e16 + 1, -1e16] =>",
    "copy = entries",
    "sum(copy) =>",
    "dot(copy, [1, 1]) =>",
    "m = [[1, 1], [1, 1 + 1e-16]]",
    "det(m) * 1e16 =>",
    "transpose([[1e16 + 1]]) =>",
  ]
  await setLines(page, lines)
  const answers = page.locator(".np-answer-value")
  await expect(answers).toHaveText([
    "[10,000,000,000,000,001, −10,000,000,000,000,000]",
    "1",
    "1",
    "1",
    "[10,000,000,000,000,001]ᵀ",
  ])
  await page.getByRole("button", { name: "Share & export", exact: true }).click()
  await page.getByRole("menuitem", { name: "Copy with answers" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("10,000,000,000,000,001")

  // Both entries round to the same double, so the edit must invalidate by provenance.
  lines[0] = "entries = [1e16, -1e16] =>"
  await setLines(page, lines)
  await expect(answers.nth(1)).toHaveText("0")
  await expect(answers.nth(2)).toHaveText("0")
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible()
  await page.reload()
  await expect(answers.nth(1)).toHaveText("0")
  await expect(answers.nth(3)).toHaveText("1")
})
