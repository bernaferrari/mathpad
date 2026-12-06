import { expect, test, type Page } from "@playwright/test"

const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)

const FIXTURE = [
  "# Heading",
  "x = 4",
  "theta = (x^2)/2 =>",
  "// **bold** and $x^2$ and ${x}",
  "- bullet words",
  "![portrait](missing:photo)",
  "```mermaid",
  "flowchart LR",
  "A-->B",
  "```",
].join("\n")

async function fixtureNotebook(page: Page) {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  // The fixture stands in for a notebook that already exists — like one opened
  // from storage it must not be undoable back to empty, or fast follow-up edits
  // group with the insertion and a single undo swallows the whole document.
  await editor.evaluate((el, text) => {
    const doc = {
      type: "doc",
      content: text.split("\n").map((line) => ({
        type: "paragraph",
        ...(line ? { content: [{ type: "text", text: line }] } : {}),
      })),
    }
    ;(el as any).editor
      .chain()
      .command(({ tr }: any) => {
        tr.setMeta("addToHistory", false)
        return true
      })
      .setContent(doc)
      .run()
  }, FIXTURE)
  // A calculation's answer means the worker caught up.
  await expect(page.locator(".np-answer-value").first()).toHaveText("8", { timeout: 10000 })
  return editor
}

test("source view shows the whole notebook literally and stays fully editable", async ({ page }) => {
  await fixtureNotebook(page)

  // Rendered baseline: typeset math, a diagram, an image figure, hidden markdown.
  await expect(page.locator(".np-typeset").first()).toBeVisible()
  await expect(page.locator(".np-diagram")).toBeVisible()
  await expect(page.locator(".np-image")).toBeVisible()

  // Open the answer's work and place a known selection inside `x = 4`.
  await page.locator("button.np-answer").first().click()
  await expect(page.locator(".np-work")).toBeVisible()
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    // A known selection inside the `theta` calculation line.
    let anchor = 1
    ed.state.doc.forEach((_node: any, pos: number, index: number) => {
      if (index === 2) anchor = pos + 2
    })
    ed.commands.setTextSelection({ from: anchor, to: anchor + 2 })
  })
  const before = await page.evaluate(() => ({
    sel: {
      from: (document.querySelector(".np-paper") as any).editor.state.selection.from,
      to: (document.querySelector(".np-paper") as any).editor.state.selection.to,
    },
    doc: (document.querySelector(".np-paper") as any).editor.state.doc.textBetween(
      0,
      (document.querySelector(".np-paper") as any).editor.state.doc.content.size,
      "\n",
      "\n",
    ),
  }))

  // Choose Source via the desktop View radio.
  await page.getByRole("button", { name: "View", exact: true }).click()
  await expect(page.getByRole("menuitemradio", { name: "Rendered" })).toBeChecked()
  await page.getByRole("menuitemradio", { name: "Source" }).click()

  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")
  // Same selection, byte-identical document — the switch edits nothing.
  const after = await page.evaluate(() => ({
    sel: {
      from: (document.querySelector(".np-paper") as any).editor.state.selection.from,
      to: (document.querySelector(".np-paper") as any).editor.state.selection.to,
    },
    doc: (document.querySelector(".np-paper") as any).editor.state.doc.textBetween(
      0,
      (document.querySelector(".np-paper") as any).editor.state.doc.content.size,
      "\n",
      "\n",
    ),
  }))
  expect(after).toEqual(before)

  // Nothing rendered remains.
  for (const selector of [
    ".np-typeset",
    ".np-greek",
    ".np-diagram",
    ".np-image",
    ".np-raw-hidden",
    ".np-bullet-marker",
    ".np-work",
    ".np-spark",
    ".np-inline-plot",
  ]) {
    await expect(page.locator(selector)).toHaveCount(0)
  }

  // Every paragraph reads exactly as typed.
  expect(await line(page, 0).innerText()).toBe("# Heading")
  expect(await line(page, 1).innerText()).toBe("x = 4")
  expect(await line(page, 2).innerText()).toMatch(/^theta = \(x\^2\)\/2 =>/)
  expect(await line(page, 3).innerText()).toBe("// **bold** and $x^2$ and ${x}")
  expect(await line(page, 4).innerText()).toBe("- bullet words")
  expect(await line(page, 5).innerText()).toBe("![portrait](missing:photo)")
  expect(await line(page, 6).innerText()).toBe("```mermaid")
  expect(await line(page, 7).innerText()).toBe("flowchart LR")
  expect(await line(page, 8).innerText()).toBe("A-->B")
  expect(await line(page, 9).innerText()).toBe("```")

  // The compact plain answer sits next to its expression.
  const answer = page.locator(".np-source-answer")
  await expect(answer).toHaveCount(1)
  await expect(answer.locator(".np-answer-value")).toHaveText("8")
  expect(await answer.evaluate((el) => el.tagName)).toBe("SPAN")

  // Editing in Source recalculates: x 4 → 5 makes theta 12.5. Real clicks and
  // keys: after the menu closes focus sits on its trigger, so the caret is
  // placed the way a user would — clicking into the line.
  await line(page, 1).click()
  await page.keyboard.press("End")
  await page.keyboard.press("Backspace")
  await page.keyboard.type("5")
  await expect(answer.locator(".np-answer-value")).toHaveText("12.5", { timeout: 10000 })
  expect(await line(page, 1).innerText()).toBe("x = 5")

  // Undo crosses the view switch transparently — the switch itself never undoes.
  await page.keyboard.press("ControlOrMeta+z")
  await expect(answer.locator(".np-answer-value")).toHaveText("8", { timeout: 10000 })
  expect(await line(page, 1).innerText()).toBe("x = 4")
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")
})

test("reloading keeps source view; the command menu restores the rendered notebook", async ({ page }) => {
  await fixtureNotebook(page)
  await page.getByRole("button", { name: "View", exact: true }).click()
  await page.getByRole("menuitemradio", { name: "Source" }).click()
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")

  await page.reload()
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")
  expect(await line(page, 0).innerText()).toBe("# Heading")
  await expect(page.locator(".np-typeset")).toHaveCount(0)
  await expect(page.locator(".np-source-answer")).toContainText("8", { timeout: 10000 })

  await page.keyboard.press("ControlOrMeta+k")
  await page.getByPlaceholder("Type a command or notebook name…").fill("rendered")
  await page.getByRole("option", { name: "Switch to Rendered view" }).click()
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "rendered")
  await expect(page.locator(".np-typeset").first()).toBeVisible()
  await expect(page.locator(".np-diagram")).toBeVisible()
  await expect(page.locator(".np-image")).toBeVisible()
  await expect(page.locator("button.np-answer").first()).toContainText("8")
})

test("a legacy mathpad.typeset=off preference means source, with literal LaTeX pasting", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mathpad.typeset", "off"))
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")

  // Pasted LaTeX stays exactly as copied — no conversion, no toast.
  await editor.click()
  await page.evaluate(() => navigator.clipboard.writeText("\\frac{1}{2}"))
  await page.keyboard.press("ControlOrMeta+v")
  await expect(line(page, 0)).toHaveText("\\frac{1}{2}")
  await expect(page.getByText("Converted pasted LaTeX")).toHaveCount(0)
})

test("printing from source renders the work during the print and restores source after", async ({ page }) => {
  await fixtureNotebook(page)
  await page.getByRole("button", { name: "View", exact: true }).click()
  await page.getByRole("menuitemradio", { name: "Source" }).click()
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")

  await page.evaluate(() => {
    ;(window as any).printSnapshot = null
    window.print = () => {
      ;(window as any).printSnapshot = {
        work: document.querySelectorAll(".np-work").length,
        view: document.querySelector(".np-paper")?.getAttribute("data-notebook-view"),
        answers: document.querySelectorAll("button.np-answer").length,
      }
      window.dispatchEvent(new Event("afterprint"))
    }
  })
  await page.keyboard.press("ControlOrMeta+p")
  await expect.poll(() => page.evaluate(() => (window as any).printSnapshot)).not.toBeNull()
  const snapshot = await page.evaluate(() => (window as any).printSnapshot)
  // During the print the notebook is fully rendered with the work unfolded.
  expect(snapshot.view).toBe("rendered")
  expect(snapshot.work).toBeGreaterThan(0)
  expect(snapshot.answers).toBeGreaterThan(0)
  // After printing, source returns — and the preference was never rewritten.
  await expect(page.locator(".np-paper")).toHaveAttribute("data-notebook-view", "source")
  await expect(page.locator(".np-work")).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("mathpad.typeset"))).toBe("off")
})

test("a composition ending in Source does not suppress the projection back in Rendered", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper[contenteditable]")
  await expect(paper).toBeVisible()
  await paper.click()
  await page.keyboard.type("1/2")
  const first = page.locator(".np-paper > p").first()
  await expect(first.locator(".np-active-notation mfrac")).toBeVisible()

  // Simulated IME begins in Rendered — the line drops to raw source.
  await page.evaluate(() => {
    document.querySelector(".np-paper")!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
  })
  await expect(first.locator(".np-active-notation")).toHaveCount(0)

  // Switch to Source with the mouse — no key delivery mid-composition.
  await page.getByRole("button", { name: "View", exact: true }).click()
  await page.getByRole("menuitemradio", { name: "Source" }).click()
  await expect(paper).toHaveAttribute("data-notebook-view", "source")

  // The composition ends while still in Source.
  await page.evaluate(() => {
    document.querySelector(".np-paper")!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))
  })

  // Back in Rendered the live projection must return for the same line.
  await page.getByRole("button", { name: "View", exact: true }).click()
  await page.getByRole("menuitemradio", { name: "Rendered" }).click()
  await expect(paper).toHaveAttribute("data-notebook-view", "rendered")
  await expect(first.locator(".np-active-notation mfrac")).toBeVisible()
  expect(await first.innerText()).not.toBe("")
  const text = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    const lines: string[] = []
    ed.state.doc.forEach((n: any) => lines.push(n.textContent))
    return lines[0]
  })
  expect(text).toBe("1/2")
})
