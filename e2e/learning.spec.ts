import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

/**
 * Caret at the very end of the notebook, with keyboard focus. TipTap's
 * focus() moves the caret now but focuses on the next frame — wait for it,
 * or the first keystrokes go to <body>.
 */
async function caretAtEnd(page: Page) {
  await page.locator(".np-paper").evaluate((el) => (el as any).editor.commands.focus("end"))
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains("np-paper"))).toBe(true)
}

async function blankNotebook(page: Page) {
  await page.goto("/app#new")
  await page.locator(".np-paper").click()
}
const line = (page: Page, n: number) => page.locator(".np-paper > p").nth(n)

test("a typo gets 'Did you mean…?' and a one-click fix", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("speed = 12")
  await page.keyboard.press("Enter")
  await page.keyboard.type("sped * 2 =>")
  await page.keyboard.press("Escape")
  // The fix is the suggestion: one button, no second "Did you mean" line.
  await line(page, 1).getByRole("button", { name: "Use speed?" }).click()
  await expect(line(page, 1)).toContainText("speed * 2 =>")
  await expect(line(page, 1).locator(".np-answer-value")).toHaveText("24")
})

test("solve() shows the algebra step by step", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type('solve("2x + 3 = 11") =>')
  await page.keyboard.press("Escape")
  await page.keyboard.press("ControlOrMeta+Enter")
  const work = page.locator(".np-work")
  await expect(work.locator("math").first()).toBeVisible()
  await expect(work).toContainText("subtract 3")
  await expect(work).toContainText("divide by 2")
  const frac = work.locator("mfrac").first()
  await expect(frac).toContainText("8")
  await expect(frac).toContainText("2")
  await expect(work.locator("math").last()).toContainText(/x\s*=\s*4/)
})

test("a numerical root assignment shows that the search may miss other roots", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type('root = solve("exp(x) - 2 = 0") =>')
  await expect(page.locator(".np-answer-value")).toHaveText("x ≈ 0.6931")
  await expect(page.locator(".np-answer-notice")).toHaveText("Numerical search may miss other roots")
})

test("functions get a mini graph that opens the full graph", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("f(x) = x^2 - 4")
  await page.keyboard.press("Escape")
  const spark = line(page, 0).getByRole("button", { name: "Open the graph of f" })
  await expect(spark).toBeVisible()
  await spark.click()
  await expect(page.getByRole("tab", { name: "Graph", selected: true })).toBeVisible()
  await expect(page.getByRole("img", { name: "Graph of f" })).toBeVisible()
})

test("large function values produce finite mini and full graph coordinates", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("huge(x) = 1e308 * sin(x)")
  await page.keyboard.press("Escape")
  const spark = line(page, 0).getByRole("button", { name: "Open the graph of huge" })
  await expect(spark).toBeVisible()
  expect(await spark.locator("path").getAttribute("d")).not.toMatch(/NaN|Infinity/)
  await spark.click()
  const graph = page.getByRole("img", { name: "Graph of huge" })
  await expect(graph.locator("path")).toHaveCount(1)
  const path = await graph.locator("path").getAttribute("d")
  expect(path).toMatch(/^M/)
  expect(path).not.toMatch(/NaN|Infinity/)
})

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`accessibility (${colorScheme})`, () => {
    test.use({ colorScheme, reducedMotion: "reduce" })
    for (const [name, url] of [
      ["landing", "/"],
      ["notebook", "/app#template=welcome"],
    ] as const) {
      test(`${name} has no accessibility violations`, async ({ page }) => {
        await page.goto(url)
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`))
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
        if (name === "notebook") await expect(page.locator("button.np-answer").first()).toBeVisible()
        const results = await new AxeBuilder({ page }).analyze()
        expect(
          results.violations.map(
            (v) =>
              `${v.id}: ${v.help} → ${v.nodes
                .slice(0, 3)
                .map((n) => n.target.join(" "))
                .join(" | ")}`,
          ),
        ).toEqual([])
      })
    }
  })
}

test("two tabs stay in sync", async ({ context }) => {
  const a = await context.newPage()
  await a.goto("/app#template=welcome")
  await expect(a.locator(".np-paper")).toContainText("Welcome to MathPad")
  const b = await context.newPage()
  await b.goto("/app")
  await expect(b.locator(".np-paper")).toContainText("Welcome to MathPad")

  // Edit in A (the tab in front); B is in the background.
  await a.bringToFront()

  await caretAtEnd(a)
  await a.keyboard.press("Enter")
  await a.keyboard.type("synced = 41 + 1 =>")
  await a.keyboard.press("Escape")
  await expect(b.locator(".np-paper")).toContainText("synced = 41 + 1", { timeout: 5000 })
  await expect(b.locator(".np-paper > p", { hasText: "synced" }).locator(".np-answer-value")).toHaveText("42")

  // A new notebook in A shows up in B's list.
  await a.getByRole("button", { name: "New notebook" }).click()
  await a.locator(".np-paper").click()
  await a.keyboard.type("# From the other tab")
  await expect(b.getByRole("navigation", { name: "Notebooks" })).toContainText("From the other tab", { timeout: 5000 })
})

test("comparisons answer true/false and matrices show their values", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("0.1 + 0.2 == 0.3 =>")
  await page.keyboard.press("Enter")
  await page.keyboard.type("A = [[4, -1], [-1, 4]]")
  await page.keyboard.press("Enter")
  await page.keyboard.type("b = [[3], [3]]")
  await page.keyboard.press("Enter")
  await page.keyboard.type("matmul(inv(A), b) =>")
  await page.keyboard.press("Escape")
  await expect(line(page, 0).locator(".np-answer-value")).toHaveText("true")
  // A matrix answer is drawn as a matrix; its label keeps the text form.
  await expect(line(page, 3).locator("[data-np-answer]")).toHaveAttribute("aria-label", /\[1, 1\]ᵀ/)
  await expect(line(page, 3).locator(".np-answer-value mtable")).toHaveCount(1)
})

test("graph ignores horizontal wheel input and samples continuously on the same worker", async ({ page }) => {
  await blankNotebook(page)
  await page.keyboard.type("f(x) = x")
  const spark = page.getByRole("button", { name: "Open the graph of f" })
  await expect(spark).toBeVisible()
  await page.evaluate(() => {
    const traffic = { requests: 0, workers: 0 }
    Object.assign(window, { graphTraffic: traffic })
    const workers = new WeakSet<Worker>()
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof send>) {
      if (args[0]?.kind === "graph") {
        traffic.requests++
        if (!workers.has(this)) {
          workers.add(this)
          traffic.workers++
        }
      }
      Reflect.apply(send, this, args)
    } as typeof send
  })
  const traffic = () =>
    page.evaluate(() => Reflect.get(window, "graphTraffic") as { requests: number; workers: number })
  await spark.click()
  const graph = page.getByRole("img", { name: "Graph of f" })
  await expect(graph.locator("path")).toHaveCount(1)
  expect(await traffic()).toEqual({ requests: 1, workers: 1 })

  await graph.dispatchEvent("wheel", { deltaX: 100, deltaY: 0 })
  await page.waitForTimeout(120)
  expect(await traffic()).toEqual({ requests: 1, workers: 1 })

  await graph.dispatchEvent("wheel", { deltaY: -100 })
  await expect.poll(traffic).toEqual({ requests: 2, workers: 1 })
  const bounds = await graph.boundingBox()
  expect(bounds).not.toBeNull()
  const x = bounds!.x + 30,
    y = bounds!.y + bounds!.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    const duringDrag = await graph.evaluate(
      async (svg, { x, y }) => {
        for (let i = 1; i <= 20; i++) {
          svg.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x + i * 3, clientY: y }))
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        return Reflect.get(window, "graphTraffic") as { requests: number; workers: number }
      },
      { x, y },
    )
    expect(duringDrag.requests).toBeGreaterThan(3)
    expect(duringDrag.workers).toBe(1)
  } finally {
    await page.mouse.up()
  }
})
