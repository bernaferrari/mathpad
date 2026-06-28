import { describe, expect, it } from "vitest"
import { MathEngine } from "../lib/math-engine"

/** Minimal PM-like doc for tests */
function fakeDoc(paragraphs: string[]) {
  const nodes = paragraphs.map((text) => ({
    type: { name: "paragraph" },
    textContent: text,
    attrs: {},
  }))
  return {
    textContent: paragraphs.join("\n"),
    descendants(fn: (node: any, pos: number) => void) {
      let pos = 0
      for (const n of nodes) {
        fn(n, pos)
        pos += n.textContent.length + 1
      }
    },
  }
}

describe("MathEngine incremental cache", () => {
  it("reuses prefix variables when only a suffix line changes", () => {
    const engine = new MathEngine({
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    })
    const d1 = fakeDoc(["x = 10", "y = x * 2 =>"])
    const r1 = engine.process(d1)
    expect(r1.doc.variables.x).toBe(10)

    const engine2 = new MathEngine({
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    })
    const d2 = fakeDoc(["x = 10", "y = x * 3 =>"])
    const r2 = engine2.process(d2, r1.cache)
    expect(r2.doc.variables.x).toBe(10)
    // y should reflect new multiplier via => result map non-empty or var
    expect(r2.cache.lineKeys.length).toBe(2)
    expect(r2.cache.lineKeys[0]).toBe(r1.cache.lineKeys[0])
  })

  it("returns same snapshot when fullText unchanged", () => {
    const engine = new MathEngine({
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    })
    const d = fakeDoc(["a = 1", "b = a + 1 =>"])
    const r1 = engine.process(d)
    const engine2 = new MathEngine({
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    })
    const r2 = engine2.process(d, r1.cache)
    expect(r2.cache).toBe(r1.cache)
  })
})
