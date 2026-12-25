import { expect, test } from "@playwright/test"

test("the desktop demo shows the full trajectory beside its calculation and reflows on phones", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 })
  await page.goto("/")
  const demo = page.getByRole("region", { name: "Interactive example" })
  const notebook = demo.getByRole("textbox", { name: "Notebook" })
  const plot = notebook.locator(".np-inline-plot-frame")
  const answer = notebook.getByRole("button", { name: /Answer 4\.0816/ })
  await expect(plot).toBeInViewport({ ratio: 1 })
  const desktop = (await plot.boundingBox())!
  const result = (await answer.boundingBox())!
  expect(desktop.x).toBeGreaterThan(result.x + result.width)
  await answer.click()
  await expect(notebook.locator(".np-work")).toBeVisible()
  expect((await plot.boundingBox())!.x).toBe(desktop.x)
  await page.setViewportSize({ width: 375, height: 812 })
  const mobileResult = (await answer.boundingBox())!
  expect((await plot.boundingBox())!.y).toBeGreaterThan(mobileResult.y + mobileResult.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await page.setViewportSize({ width: 320, height: 690 })
  const labels = plot.locator("text.np-plot-label")
  await expect(labels).toHaveCount(3)
  const sizes = await labels.evaluateAll((nodes) =>
    nodes.map((node) => {
      const label = node as SVGTextElement
      const frame = label.ownerSVGElement!.getBoundingClientRect()
      const box = label.getBoundingClientRect()
      return {
        visible: box.left >= frame.left && box.right <= frame.right,
        pixels: parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM()!.a,
      }
    }),
  )
  for (const label of sizes) {
    expect(label.visible).toBe(true)
    expect(label.pixels).toBeGreaterThanOrEqual(9.5)
  }
})

test("pointer inspection picks the right branch and only reports real scatter observations", async ({ page }) => {
  await page.goto("/app#new")
  const notebook = page.getByRole("textbox", { name: "Notebook", exact: true })
  await notebook.click()
  await page.keyboard.insertText("parametric(cos(t),sin(t)) =>\nscatter([1,2],[10,20]) =>")
  const plots = notebook.locator(".np-inline-plot")
  await expect(plots).toHaveCount(2)
  const circle = plots.first()
  await circle.scrollIntoViewIfNeeded()
  const box = (await circle.locator("svg").boundingBox())!
  // The two points at x = 0 lie on opposite halves of the circle.
  for (const [height, expected] of [
    [0.18, ", 1)"],
    [0.8, ", -1)"],
  ] as const) {
    await page.mouse.move(box.x + box.width * (244 / 460), box.y + box.height * height)
    await expect(circle.locator(".np-inline-plot-readout")).toContainText(expected)
  }
  const scatter = plots.last()
  await scatter.scrollIntoViewIfNeeded()
  const point = (await scatter.locator("svg circle").first().boundingBox())!
  await page.mouse.move(point.x + 8, point.y - 5)
  await expect(scatter.locator(".np-inline-plot-readout")).toHaveText("(1, 10)")
})
