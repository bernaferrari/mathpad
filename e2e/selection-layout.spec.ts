import { expect, test, type Page } from "@playwright/test"

/**
 * Selection stability: clicking, double-clicking or moving the caret across a
 * rendered line must never move the line, its tokens, or its answer. The caret
 * and partial selections are pure paint over the real glyphs — geometry is the
 * value here, so everything is measured in CSS px against document coordinates,
 * at EVERY caret offset rather than only after a round trip.
 */

// `each` really evaluates: slices and friends are defined before it.
const PIZZA = [
  "pizzas = 3", // 0
  "price = 14.50", // 1
  "cost = pizzas * price =>", // 2
  "slices = pizzas * 8", // 3
  "friends = 5", // 4
  "each = slices / friends =>", // 5
].join("\n")

const LINE = {
  pizzas: 0,
  price: 1,
  cost: 2,
  slices: 3,
  friends: 4,
  each: 5,
} as const

// These geometry checks measure a fraction bar and its numerator/denominator.
// Phones use inline division for short operands in automatic mode.
async function useStackedFractions(page: Page) {
  await page.addInitScript(() => localStorage.setItem("mathpad.fractions", "stacked"))
}

async function pizzaNotebook(page: Page) {
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  // The fixture stands in for a notebook that already exists — like one opened
  // from storage it must not be undoable back to empty.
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
  }, PIZZA)
  // cost = 43.5 and the fraction answer 4.8 mean the worker caught up.
  await expect(page.locator(".np-answer-value").nth(0)).toHaveText("43.5", { timeout: 10000 })
  await expect(page.locator(".np-answer-value").nth(1)).toHaveText("4.8", { timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)
  return editor
}

interface Geometry {
  rows: { x: number; y: number }[]
  answers: { x: number; y: number }[]
  tokens: { text: string; x: number; y: number; w: number; tag: string }[]
}

/** Row tops, answer positions and the ink of every typeset token, in document coordinates. */
async function measureGeometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll(".np-paper > p")].map((p) => {
      const r = p.getBoundingClientRect()
      return { x: r.left, y: r.top + scrollY }
    })
    const answers = [...document.querySelectorAll(".np-answer")].map((a) => {
      const r = a.getBoundingClientRect()
      return { x: r.left, y: r.top + scrollY }
    })
    const tokens = [...document.querySelectorAll(".np-paper .np-typeset mi, .np-paper .np-typeset mn")].map((el) => {
      const r = el.getBoundingClientRect()
      return { text: el.textContent ?? "", x: r.left, y: r.top + scrollY, w: r.width, tag: el.tagName.toLowerCase() }
    })
    return { rows, answers, tokens }
  })
}

const drift = (before: { x: number; y: number }[], after: { x: number; y: number }[]) =>
  before.map((b, i) => Math.max(Math.abs(b.x - (after[i]?.x ?? NaN)), Math.abs(b.y - (after[i]?.y ?? NaN))))

test("clicking flat variables keeps every row, token and answer in place", async ({ page }) => {
  await pizzaNotebook(page)
  const before = await measureGeometry(page)
  expect(before.tokens.length).toBeGreaterThan(4)

  // Click the `price` occurrence in the cost line — a flat formula.
  const costLine = page.locator(".np-paper > p").nth(LINE.cost)
  await costLine.locator(".np-typeset mi", { hasText: "price" }).first().click()
  await expect(costLine.locator(".np-active-notation")).toBeVisible()
  await page.waitForTimeout(150)
  const afterPrice = await measureGeometry(page)
  for (const d of drift(before.rows, afterPrice.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, afterPrice.answers)) expect(d).toBeLessThanOrEqual(0.25)
  const priceTokenBefore = before.tokens.filter((t) => t.text === "price")
  const priceTokenAfter = afterPrice.tokens.filter((t) => t.text === "price")
  expect(priceTokenAfter.length).toBe(priceTokenBefore.length)
  priceTokenBefore.forEach((token, i) => {
    expect(Math.abs(priceTokenAfter[i].x - token.x)).toBeLessThanOrEqual(0.25)
    expect(Math.abs(priceTokenAfter[i].w - token.w)).toBeLessThanOrEqual(0.25)
  })

  // Independently: click `pizzas` in the cost line and compare against the
  // original inactive geometry — not the intermediate state.
  await costLine.locator(".np-typeset mi", { hasText: "pizzas" }).first().click()
  await page.waitForTimeout(150)
  const afterPizzas = await measureGeometry(page)
  for (const d of drift(before.rows, afterPizzas.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, afterPizzas.answers)) expect(d).toBeLessThanOrEqual(0.25)
  const pizzasBefore = before.tokens.filter((t) => t.text === "pizzas")
  const pizzasAfter = afterPizzas.tokens.filter((t) => t.text === "pizzas")
  expect(pizzasAfter.length).toBe(pizzasBefore.length)
  pizzasBefore.forEach((token, i) => {
    expect(Math.abs(pizzasAfter[i].x - token.x)).toBeLessThanOrEqual(0.25)
    expect(Math.abs(pizzasAfter[i].w - token.w)).toBeLessThanOrEqual(0.25)
  })

  // Every token keeps its glyph identity, width and position.
  expect(afterPizzas.tokens.length).toBe(before.tokens.length)
  before.tokens.forEach((token, i) => {
    const now = afterPizzas.tokens[i]
    expect(now.text).toBe(token.text)
    expect(now.tag).toBe(token.tag)
    expect(Math.abs(now.x - token.x)).toBeLessThanOrEqual(0.25)
    expect(Math.abs(now.y - token.y)).toBeLessThanOrEqual(0.25)
    expect(Math.abs(now.w - token.w)).toBeLessThanOrEqual(0.25)
  })
})

test("every caret offset of the fraction line keeps the answer and rows exactly in place", async ({ page }) => {
  await pizzaNotebook(page)
  // Park the caret on another line: the inactive geometry is the baseline.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    ed.commands.setTextSelection(2)
  })
  await expect(page.locator(".np-paper > p").nth(LINE.pizzas).locator(".np-active-notation")).toBeVisible()
  const baseline = await measureGeometry(page)
  const fraction = page
    .locator(".np-paper > p")
    .nth(LINE.each)
    .locator(".np-typeset :is(mfrac, .np-inline-division)")
    .first()
  const fractionSelector = await fraction.evaluate((el) => (el.matches("mfrac") ? "mfrac" : ".np-inline-division"))

  // Synchronously walk every caret offset of `each = slices / friends =>` in
  // one script: positions can't drift between measurements, and every single
  // one is checked — no round-trip blind spots.
  const scan = await page.evaluate(
    ({ lineIndex, fractionSelector }) => {
      const ed = (document.querySelector(".np-paper") as any).editor
      let start = 1
      ed.state.doc.forEach((_n: any, pos: number, index: number) => {
        if (index === lineIndex) start = pos + 1
      })
      const length = ed.state.doc.child(lineIndex).textContent.length
      const out: {
        i: number
        answers: { x: number; y: number }[]
        rows: number[]
        frac: boolean
        proj: boolean
        arrowW: number | null
      }[] = []
      for (let i = 0; i <= length; i++) {
        ed.commands.setTextSelection(start + i)
        const answers = [...document.querySelectorAll(".np-answer")].map((a) => {
          const r = a.getBoundingClientRect()
          return { x: r.left, y: r.top + scrollY }
        })
        const rows = [...document.querySelectorAll(".np-paper > p")].map((p) => p.getBoundingClientRect().top + scrollY)
        const line = document.querySelectorAll(".np-paper > p")[lineIndex]
        const arrow = line.querySelector(".np-result-arrow")
        out.push({
          i,
          answers,
          rows,
          proj: !!line.querySelector(".np-active-notation"),
          frac: !!line.querySelector(`.np-active-notation ${fractionSelector}`),
          arrowW: arrow ? arrow.getBoundingClientRect().width : null,
        })
      }
      return out
    },
    { lineIndex: LINE.each, fractionSelector },
  )

  let worst = { d: 0, i: -1, what: "" }
  const arrowWidths = new Set<number>()
  for (const step of scan) {
    // The projection — with its fraction — never drops at any offset.
    expect(step.proj, `projection missing at offset ${step.i}`).toBe(true)
    expect(step.frac, `fraction layout changed at offset ${step.i}`).toBe(true)
    if (step.arrowW !== null) arrowWidths.add(Math.round(step.arrowW * 1000))
    step.answers.forEach((a, k) => {
      const base = baseline.answers[k]
      if (!base) return
      const d = Math.max(Math.abs(a.x - base.x), Math.abs(a.y - base.y))
      if (d > worst.d) worst = { d, i: step.i, what: `answer ${k}` }
    })
    step.rows.forEach((y, k) => {
      const d = Math.abs(y - baseline.rows[k].y)
      if (d > worst.d) worst = { d, i: step.i, what: `row ${k} top` }
    })
  }
  expect(worst.d, `max drift ${worst.d.toFixed(4)}px on ${worst.what} at caret offset ${worst.i}`).toBeLessThanOrEqual(
    0.25,
  )
  // The arrow's box never changes width — including the offset inside `=>`.
  expect(arrowWidths.size, `arrow widths seen: ${[...arrowWidths].join(", ")}`).toBe(1)

  // The document was never touched by the scan.
  expect(
    await page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n", "\n")
    }),
  ).toBe(PIZZA)
})

test("real keyboard traversal of the fraction line never moves its answer", async ({ page }) => {
  await useStackedFractions(page)
  await pizzaNotebook(page)
  await page.evaluate((lineIndex) => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    let start = 1
    ed.state.doc.forEach((_n: any, pos: number, index: number) => {
      if (index === lineIndex) start = pos + 1
    })
    ed.commands.setTextSelection(start)
  }, LINE.each)
  await expect(page.locator(".np-paper > p").nth(LINE.each).locator(".np-active-notation mfrac")).toBeVisible()
  const before = await measureGeometry(page)

  // Real keys this time: all the way across the line and back. The elided
  // slash is a one-key bridge now, so the caret reaches the exact source end
  // in fewer presses than characters — stop there, never into the next line.
  const length = "each = slices / friends =>".length
  const caretInLine = () =>
    page.evaluate((lineIndex) => {
      const ed = (document.querySelector(".np-paper") as any).editor
      const line = ed.state.doc.child(lineIndex)
      let start = 1
      ed.state.doc.forEach((_n: any, pos: number, index: number) => {
        if (index === lineIndex) start = pos + 1
      })
      return {
        caret: ed.state.selection.from - start,
        len: line.textContent.length,
        line: ed.state.selection.$from.index(0),
      }
    }, LINE.each)
  for (let step = 0; step < length; step++) {
    const at = await caretInLine()
    if (at.caret >= at.len) break
    await page.keyboard.press("ArrowRight")
    // Native caret moves reach ProseMirror's state on selectionchange, not
    // synchronously with the keypress — wait for this press to land.
    await expect.poll(async () => (await caretInLine()).caret).not.toBe(at.caret)
    expect(await page.locator(".np-paper > p").nth(LINE.each).locator(".np-active-notation mfrac").count()).toBe(1)
  }
  // The exact end of the source, in the same line — never past it.
  const endState = await caretInLine()
  expect(endState.caret).toBe(length)
  expect(endState.line).toBe(LINE.each)
  for (let step = 0; step < length; step++) {
    const at = await caretInLine()
    if (at.caret <= 0) break
    await page.keyboard.press("ArrowLeft")
    await expect.poll(async () => (await caretInLine()).caret).not.toBe(at.caret)
  }
  const startState = await caretInLine()
  expect(startState.caret).toBe(0)
  expect(startState.line).toBe(LINE.each)
  const after = await measureGeometry(page)
  for (const d of drift(before.rows, after.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, after.answers)) expect(d).toBeLessThanOrEqual(0.25)
})

test("the caret overlay lies over the token the caret is inside", async ({ page }) => {
  await useStackedFractions(page)
  await pizzaNotebook(page)
  await page.evaluate((lineIndex) => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    let start = 1
    ed.state.doc.forEach((_n: any, pos: number, index: number) => {
      if (index === lineIndex) start = pos + 1
    })
    // Inside `friends` (starts at source offset 16 of the line).
    ed.commands.setTextSelection(start + 18)
  }, LINE.each)
  const line = page.locator(".np-paper > p").nth(LINE.each)
  await expect(line.locator(".np-active-notation")).toBeVisible()
  const caret = line.locator(".np-notation-caret:visible")
  await expect(caret).toBeVisible()
  const boxes = await page.evaluate((lineIndex) => {
    const line = [...document.querySelectorAll(".np-paper > p")][lineIndex]
    const c = line.querySelector(".np-notation-caret")!.getBoundingClientRect()
    const leaf = line.querySelector("mfrac > *:nth-child(2) [data-slot-from]")!.getBoundingClientRect()
    return {
      c: { x: c.left, y: c.top, b: c.bottom, h: c.height },
      leaf: { x: leaf.left, r: leaf.right, y: leaf.top, b: leaf.bottom },
    }
  }, LINE.each)
  expect(boxes.c.x).toBeGreaterThanOrEqual(boxes.leaf.x - 2)
  expect(boxes.c.x).toBeLessThanOrEqual(boxes.leaf.r + 2)
  // Center-y inside the token, within a small ascent tolerance.
  const centerY = boxes.c.y + boxes.c.h / 2
  expect(centerY).toBeGreaterThan(boxes.leaf.y - 4)
  expect(centerY).toBeLessThan(boxes.leaf.b + 4)
  expect(boxes.c.h).toBeGreaterThan(8)
})

test("the caret beside the elided slash anchors to the operand beside it", async ({ page }) => {
  await useStackedFractions(page)
  await pizzaNotebook(page)
  // Caret exactly before the `/` (offset 14) and exactly after it (offset 15):
  // no leaf owns those positions, but the projection must not drop — the caret
  // anchors to the trailing edge of `slices` or the leading edge of `friends`.
  for (const [offset, edge] of [
    [14, "numerator"],
    [15, "denominator"],
  ] as const) {
    await page.evaluate(
      ({ lineIndex, off }) => {
        const ed = (document.querySelector(".np-paper") as any).editor
        ed.commands.focus()
        let start = 1
        ed.state.doc.forEach((_n: any, pos: number, index: number) => {
          if (index === lineIndex) start = pos + 1
        })
        ed.commands.setTextSelection(start + off)
      },
      { lineIndex: LINE.each, off: offset },
    )
    const line = page.locator(".np-paper > p").nth(LINE.each)
    await expect(line.locator(".np-active-notation mfrac")).toBeVisible()
    const boxes = await page.evaluate(
      ({ lineIndex, operand }) => {
        const line = [...document.querySelectorAll(".np-paper > p")][lineIndex]
        const caret = line.querySelector(".np-notation-caret")
        if (!caret) return null
        const cr = caret.getBoundingClientRect()
        const operandIndex = operand === "numerator" ? 1 : 2
        const leaf = line
          .querySelector(`mfrac > *:nth-child(${operandIndex}) [data-slot-from]`)!
          .getBoundingClientRect()
        return { caretX: cr.left, caretVisible: cr.height > 0, leafL: leaf.left, leafR: leaf.right }
      },
      { lineIndex: LINE.each, operand: edge },
    )
    expect(boxes, `no caret geometry at offset ${offset}`).not.toBeNull()
    expect(boxes!.caretVisible).toBe(true)
    const target = edge === "numerator" ? boxes!.leafR : boxes!.leafL
    expect(Math.abs(boxes!.caretX - target)).toBeLessThan(3)
  }
})

test("double-clicking a definition and an occurrence replaces exactly that token", async ({ page }) => {
  await pizzaNotebook(page)
  // Double-click the `price` occurrence in the cost line — the answer must
  // follow the edit and the definition line must stay intact.
  const costLine = page.locator(".np-paper > p").nth(LINE.cost)
  await costLine.locator(".np-typeset mi", { hasText: "price" }).first().dblclick()
  await page.waitForTimeout(150)
  const sel = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to)
  })
  expect(sel).toBe("price")
  await page.keyboard.type("cost_price")
  const docNow = await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    return ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n", "\n")
  })
  expect(docNow).toContain("cost = pizzas * cost_price =>")
  expect(docNow).toContain("price = 14.50")
})

test("selecting a number on an inactive line and editing keeps surrounding rows in place", async ({ page }) => {
  await pizzaNotebook(page)
  const before = await measureGeometry(page)
  const priceLine = page.locator(".np-paper > p").nth(LINE.price)
  await priceLine.locator("[data-np-num]:visible").click()
  await page.waitForTimeout(150)
  const mid = await measureGeometry(page)
  for (const d of drift(before.rows, mid.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, mid.answers)) expect(d).toBeLessThanOrEqual(0.25)
})

test("app: focus/selection interactions keep rows steady while work still opens and closes", async ({ page }) => {
  await pizzaNotebook(page)
  const before = await measureGeometry(page)

  // Selecting a variable by keyboard must not move any row.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    ed.commands.setTextSelection(2)
  })
  await page.keyboard.press("ArrowRight")
  const mid = await measureGeometry(page)
  for (const d of drift(before.rows, mid.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, mid.answers)) expect(d).toBeLessThanOrEqual(0.25)

  // Work still opens and closes. Opening it is an intentional height change —
  // rows below the expansion move on purpose — but closing it must restore
  // every row and answer exactly.
  const answer = page.locator("button.np-answer").first()
  await answer.click()
  await expect(page.locator(".np-work")).toBeVisible()
  await answer.click()
  await expect(page.locator(".np-work")).toHaveCount(0)
  const closed = await measureGeometry(page)
  for (const d of drift(before.rows, closed.rows)) expect(d).toBeLessThanOrEqual(0.25)
  for (const d of drift(before.answers, closed.answers)) expect(d).toBeLessThanOrEqual(0.25)

  // The document itself was never touched by any of it.
  expect(
    await page.evaluate(() => {
      const ed = (document.querySelector(".np-paper") as any).editor
      return ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n", "\n")
    }),
  ).toBe(PIZZA)
})

for (const width of [1280, 375, 320]) {
  test(`demo tabs keep the window, hints and following section in place at ${width}px`, async ({ page }) => {
    await page.goto("/")
    await page.setViewportSize({ width, height: 900 })
    const panel = page.getByRole("tabpanel")
    await expect(panel).toBeVisible()
    // The live editor is ready when its ProseMirror surface is visible.
    await expect(panel.locator(".ProseMirror")).toBeVisible({ timeout: 15000 })
    const tabs = page.locator('[role="tab"]:visible')
    const count = await tabs.count()
    expect(count).toBeGreaterThanOrEqual(4)

    const measure = () =>
      page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>(".np-demo-sheet:not([hidden])")!.getBoundingClientRect()
        const win = document.querySelector(".np-app-window")!.getBoundingClientRect()
        const how = document.getElementById("how")?.getBoundingClientRect()
        // The hint area: the shared grid inside the window footer.
        const hint = document.querySelector("[data-demo-hint]")?.getBoundingClientRect()
        return {
          panel: { y: panel.top + scrollY, h: panel.height },
          win: { y: win.top + scrollY, h: win.height },
          howY: how ? how.top + scrollY : null,
          hintY: hint ? hint.top + scrollY : null,
          hintH: hint ? hint.height : null,
        }
      })

    const initial = await measure()
    // EVERY tab must immediately match the initial geometry — no round trips.
    for (let i = 0; i < count; i++) {
      const label = await tabs.nth(i).innerText()
      await tabs.nth(i).click()
      // Wait for the new tab's live editor, not a timer.
      await expect(panel.locator(".ProseMirror")).toBeVisible({ timeout: 10000 })
      await page.waitForTimeout(150)
      const now = await measure()
      const dp = Math.max(Math.abs(now.panel.y - initial.panel.y), Math.abs(now.panel.h - initial.panel.h))
      const dw = Math.max(Math.abs(now.win.y - initial.win.y), Math.abs(now.win.h - initial.win.h))
      const dh = now.howY !== null && initial.howY !== null ? Math.abs(now.howY - initial.howY) : 0
      expect(now.hintY, "the demo hint grid is measurable").not.toBeNull()
      const dhint = now.hintY !== null && initial.hintY !== null ? Math.abs(now.hintY - initial.hintY) : 0
      expect(dp, `panel moved ${dp}px on tab ${i} (${label}) at width ${width}`).toBeLessThanOrEqual(0.25)
      expect(dw, `window moved ${dw}px on tab ${i} (${label}) at width ${width}`).toBeLessThanOrEqual(0.25)
      expect(dh, `#how moved ${dh}px on tab ${i} (${label}) at width ${width}`).toBeLessThanOrEqual(0.25)
      expect(dhint, `hint area moved ${dhint}px on tab ${i} (${label}) at width ${width}`).toBeLessThanOrEqual(0.25)
    }
  })
}

test("the demo sheet grows as lines are added", async ({ page }) => {
  // Content must still grow naturally: typing extra lines grows the sheet
  // rather than clipping.
  await page.goto("/")
  const panel = page.getByRole("tabpanel")
  await expect(panel.locator(".ProseMirror")).toBeVisible({ timeout: 15000 })
  const measurePanel = () =>
    page.evaluate(
      () => document.querySelector<HTMLElement>(".np-demo-sheet:not([hidden])")!.getBoundingClientRect().height,
    )
  const beforeGrow = await measurePanel()
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-demo-sheet:not([hidden]) .np-paper[contenteditable]") as any).editor
    ed.commands.focus()
    ed.commands.setTextSelection(ed.state.doc.content.size)
  })
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press("Enter")
    await page.keyboard.type(`extra${i} = ${i + 2} * 3`)
  }
  await page.waitForTimeout(600)
  const grown = await measurePanel()
  expect(grown).toBeGreaterThan(beforeGrow + 40)
  const overflow = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".np-demo-sheet:not([hidden])")!
    return panel.scrollHeight - panel.clientHeight
  })
  expect(overflow).toBeLessThanOrEqual(1)
})

test("cold handoff: the static preview and the live demo occupy the same geometry", async ({ page }) => {
  // The authored preview is server-rendered, then the live editor hydrates in
  // place. Measure as early as the document exists, then once the editor is
  // live: rows and sheet height must not move in the handoff.
  await page.goto("/", { waitUntil: "domcontentloaded" })
  const early = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".np-demo-sheet:not([hidden])")
    if (!panel) return null
    return {
      hydrated: !!panel.querySelector(".ProseMirror"),
      h: panel.getBoundingClientRect().height,
      rows: [...panel.querySelectorAll("p")].map((p) => p.getBoundingClientRect().top + scrollY),
    }
  })
  expect(early).not.toBeNull()
  await expect(page.getByRole("tabpanel").locator(".ProseMirror")).toBeVisible({ timeout: 15000 })
  await page.evaluate(() => document.fonts.ready)
  const live = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".np-demo-sheet:not([hidden])")!
    return {
      h: panel.getBoundingClientRect().height,
      rows: [...panel.querySelectorAll(".np-paper > p")].map((p) => p.getBoundingClientRect().top + scrollY),
    }
  })
  if (early!.hydrated) {
    // Hydration beat the measurement — nothing to compare, the live state was
    // never a handoff. The tab tests above still cover the steady state.
    return
  }
  expect(Math.abs(live.h - early!.h)).toBeLessThanOrEqual(0.25)
  expect(live.rows.length).toBe(early!.rows.length)
  early!.rows.forEach((y, i) => {
    expect(Math.abs(y - live.rows[i]), `row ${i} moved in the static→live handoff`).toBeLessThanOrEqual(0.25)
  })
})

test("deep fractions stay compact and the innermost digit edits exactly", async ({ page }) => {
  await useStackedFractions(page)
  await page.goto("/app#new")
  const editor = page.locator(".np-paper[contenteditable]")
  await expect(editor).toBeVisible()
  const source = [
    "ratio = 1 + 1/(1 + 1/(1 + 1/(1 + 1/2))) =>",
    "total = sum((i/2 * (3/4) - i/3 * (2/4)), i, 1, 4) =>",
  ].join("\n")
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
  }, source)
  await expect(page.locator(".np-answer-value").nth(0)).toHaveText("1.625", { timeout: 10000 })
  await expect(page.locator(".np-answer-value").nth(1)).toHaveText("2.0833", { timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)

  // Both formulas typeset as real stacked fractions — four bars each.
  expect(await page.locator(".np-paper > p").nth(0).locator(".np-typeset mfrac").count()).toBe(4)
  expect(await page.locator(".np-paper > p").nth(1).locator(".np-typeset mfrac").count()).toBe(4)

  // The deep digit floor holds: no denominator glyph below 13.9px, and the
  // whole four-deep math stays within 100px of height.
  const metrics = await page.evaluate(() => {
    const line = [...document.querySelectorAll(".np-paper > p")][0]
    const math = line.querySelector(".np-typeset math")!
    const nums = [...math.querySelectorAll("mn")].map((mn) => parseFloat(getComputedStyle(mn).fontSize))
    return { minFont: Math.min(...nums), height: math.getBoundingClientRect().height }
  })
  expect(metrics.minFont).toBeGreaterThanOrEqual(13.9)
  expect(metrics.height).toBeLessThanOrEqual(100)

  // Edit the innermost 2: select exactly that digit and type over it — only
  // it changes in the source, and the answer follows.
  await page.evaluate(() => {
    const ed = (document.querySelector(".np-paper") as any).editor
    ed.commands.focus()
    const text = ed.state.doc.child(0).textContent
    const at = text.lastIndexOf("1/2") + 2 // the innermost digit itself
    const start = ed.state.doc.resolve(1).before(1) + 1
    ed.commands.setTextSelection({ from: start + at, to: start + at + 1 })
  })
  // The digit is really selected — focus and the projection's paint are in
  // place before the keystroke, never a race against the evaluation settle.
  await expect(page.locator(".np-paper > p").nth(0).locator(".np-notation-selected")).toBeVisible()
  await page.keyboard.type("3")
  const src = await page.evaluate(
    () => (document.querySelector(".np-paper") as any).editor.state.doc.child(0).textContent,
  )
  expect(src).toBe("ratio = 1 + 1/(1 + 1/(1 + 1/(1 + 1/3))) =>")
  await expect(page.locator(".np-answer-value").nth(0)).toHaveText("1.6364", { timeout: 10000 })

  // Narrow viewport: nothing spills horizontally.
  await page.setViewportSize({ width: 375, height: 800 })
  await page.waitForTimeout(300)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})
