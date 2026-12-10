import { expect, it, vi } from "vitest"
import { DiagramRenderer } from "../../lib/notebook/diagram-renderer"

it("reports a failed lazy load and retries successfully on the next render", async () => {
  class DiagramError extends Error {}
  const renderAsync = vi.fn().mockResolvedValue({ svg: "<svg></svg>", width: 100 })
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ PeleError: DiagramError, renderAsync, enableZoom: vi.fn() })
  const renderer = new DiagramRenderer(load)
  const first = await renderer.render("graph TD", 300, "sans", "first")
  expect(first.retryable).toBe(true)
  expect(first.error).toMatch(/connection.*retry/i)
  expect(await renderer.render("graph TD", 300, "sans", "second")).toEqual({ svg: "<svg></svg>", width: 100 })
  await renderer.render("graph TD", 300, "sans", "third")
  expect(load).toHaveBeenCalledTimes(2)
  expect(renderAsync).toHaveBeenCalledTimes(2)
})

it("shares one in-flight library load across simultaneous diagrams", async () => {
  class DiagramError extends Error {}
  const load = vi.fn().mockResolvedValue({
    PeleError: DiagramError,
    renderAsync: vi.fn().mockResolvedValue({ svg: "<svg/>", width: 50 }),
  })
  const renderer = new DiagramRenderer(load)
  const results = await Promise.all([
    renderer.render("one", 300, "sans", "a"),
    renderer.render("two", 300, "sans", "b"),
  ])
  expect(results.map((r) => r.svg)).toEqual(["<svg/>", "<svg/>"])
  expect(load).toHaveBeenCalledOnce()
})
