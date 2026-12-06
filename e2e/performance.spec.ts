import { expect, test } from "@playwright/test"

/** A long, realistic notebook: variables, functions, lists, units, answers. */
function bigNotebook(lines: number) {
  const out = ["# Semester notebook"]
  for (let i = 0; out.length < lines; i++) {
    out.push(
      `// Problem ${i + 1}`,
      `a${i} = ${i + 2}`,
      `b${i} = a${i} * 3.5 + ${i}`,
      `f${i}(x) = x^2 + a${i}`,
      `f${i}(b${i}) =>`,
      `mean([a${i}, b${i}, ${i}]) =>`,
      `${i + 1} km in miles =>`,
      "",
    )
  }
  return out.slice(0, lines).join("\n")
}

test("typing stays fast in a 400-line notebook", async ({ page }) => {
  await page.goto("/app#new")
  const paper = page.locator(".np-paper")
  await expect(paper).toBeVisible()
  await paper.evaluate((el, text) => {
    const editor = (el as any).editor
    editor.commands.setContent({
      type: "doc",
      content: text
        .split("\n")
        .map((t: string) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) })),
    })
    editor.commands.focus("end")
  }, bigNotebook(400))
  await expect(page.locator(".np-answer-value").first()).toBeVisible()

  // Time each keystroke from keydown to the frame after the DOM settled.
  const measure = (where: "end" | "start") =>
    page.evaluate(async (where) => {
      const editor = (document.querySelector(".np-paper") as any).editor
      const view = editor.view
      // "start": the line after the heading — everything below must re-evaluate.
      if (where === "start") editor.commands.setTextSelection(view.state.doc.child(0).nodeSize + 1 + 4)
      else editor.commands.focus("end")
      const samples: number[] = []
      for (const ch of "123456") {
        const t0 = performance.now()
        view.dispatch(view.state.tr.insertText(ch))
        await new Promise((r) => requestAnimationFrame(() => r(null)))
        samples.push(performance.now() - t0)
      }
      return samples
    }, where)

  for (const where of ["end", "start"] as const) {
    const times = await measure(where)
    const median = [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]
    console.log(
      `keystroke ms at ${where} (400 lines): ${times.map((t) => t.toFixed(1)).join(", ")} — median ${median.toFixed(1)}`,
    )
    // One frame at 60 fps is ~16 ms; never feel sluggish (50 ms locally, 150 ms on shared CI runners).
    expect(median).toBeLessThan(process.env.CI ? 150 : 50)
  }
})
