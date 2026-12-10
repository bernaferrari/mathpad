import { describe, expect, it, vi } from "vitest"
import { MathEngine } from "../../lib/math-engine"
import { ExecutionBudget } from "../../lib/math/limits"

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
  it.each(["2+2 =>", "x = 2+2", "x = 2+2 =>"])("retries a transient timeout in %s", (line) => {
    const engine = new MathEngine()
    const doc = fakeDoc([line])
    const clock = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(2001)
    let first
    try {
      first = engine.process(doc)
    } finally {
      clock.mockRestore()
    }
    const errors = [...first.doc.errors.values(), ...first.doc.results.values()].map((result) =>
      typeof result === "string" ? result : result.value,
    )
    expect(errors.join(" ")).toMatch(/Time limit exceeded/)
    expect(engine.process(doc, first.cache).doc).toEqual(new MathEngine().process(doc).doc)
    expect(first.cache.limited).toBe(true)
    const edited = fakeDoc([line, "2+2 =>"])
    expect(engine.process(edited, first.cache).doc).toEqual(new MathEngine().process(edited).doc)
  })

  it("retries after a shared operation budget is exhausted", () => {
    const original = ExecutionBudget.prototype.check
    const check = vi.spyOn(ExecutionBudget.prototype, "check").mockImplementation(function (
      this: ExecutionBudget,
      cost = 1,
    ) {
      this.operations = this.maxOperations
      original.call(this, cost)
    })
    const doc = fakeDoc(["2+2 =>"])
    let first
    try {
      first = new MathEngine().process(doc)
    } finally {
      check.mockRestore()
    }
    expect([...first.doc.results.values()][0].value).toMatch(/Operation limit exceeded/)
    expect(first.cache.limited).toBe(true)
    expect(new MathEngine().process(doc, first.cache).doc).toEqual(new MathEngine().process(doc).doc)
  })

  it.each([
    ["matrix result", "zeros(1e5,1e5) =>"],
    ["matrix assignment", "x = zeros(1e5,1e5)"],
    ["parser nesting", `${"(".repeat(129)}1${")".repeat(129)} =>`],
  ])("marks resource exhaustion as limited: %s", (_name, line) => {
    expect(new MathEngine().process(fakeDoc([line])).cache.limited).toBe(true)
  })

  it.each(["1/0 =>", "x = first([])", 'x = "Time limit exceeded"'])(
    "keeps ordinary domain errors and text cacheable: %s",
    (line) => {
      const doc = fakeDoc([line])
      const first = new MathEngine().process(doc)
      expect(first.cache.limited).toBe(false)
      expect(new MathEngine().process(doc, first.cache).cache).toBe(first.cache)
    },
  )

  it("reuses prefix variables when only a suffix line changes", () => {
    const engine = new MathEngine({
      showSteps: false,
    })
    const d1 = fakeDoc(["x = 10", "y = x * 2 =>"])
    const r1 = engine.process(d1)
    expect(r1.doc.variables.x).toBe(10)

    const engine2 = new MathEngine({
      showSteps: false,
    })
    const d2 = fakeDoc(["x = 10", "y = x * 3 =>"])
    const r2 = engine2.process(d2, r1.cache)
    expect(r2.doc.variables.x).toBe(10)
    // y should reflect new multiplier via => result map non-empty or var
    expect(r2.cache.lineKeys.length).toBe(2)
    expect(r2.cache.lineKeys[0]).toBe(r1.cache.lineKeys[0])
  })

  it("keeps calls above a later function definition undefined", () => {
    const first = new MathEngine().process(fakeDoc(["a = f(3)", "a =>", "f(x) = x * 2"]))
    const next = new MathEngine().process(fakeDoc(["a = f(3)", "a =>", "f(x) = x * 4"]), first.cache)
    expect(next.doc.variables.a).toBeUndefined()
    expect([...next.doc.results.values()][0].type).toBe("error")
  })

  it("forgets removed functions instead of merging them back from cache", () => {
    const first = new MathEngine().process(fakeDoc(["x = 1", "f(t) = t * 2", "f(x) =>"]))
    const next = new MathEngine().process(fakeDoc(["x = 1", "// removed", "f(x) =>"]), first.cache)
    expect(next.doc.functions.f).toBeUndefined()
    expect([...next.doc.results.values()][0].type).toBe("error")
  })

  it("invalidates cached positions even if combined document text is unchanged", () => {
    const first = new MathEngine().process(fakeDoc(["x = 1", "x =>"]))
    const shifted = fakeDoc(["x = 1", "x =>"])
    const visit = shifted.descendants
    shifted.descendants = (fn) => visit((node, pos) => fn(node, pos + 10))
    const next = new MathEngine().process(shifted, first.cache)
    expect([...next.doc.results.keys()]).toEqual([16])
  })

  it("does not treat a comparison as an assignment when displaying its answer", () => {
    const { doc } = new MathEngine().process(fakeDoc(["x = 5", "x == 5 =>", "x == 6 =>"]))
    expect([...doc.results.values()].map((r) => r.value)).toEqual([1, 0])
  })

  it("reports incomplete assignments instead of silently keeping an old value", () => {
    const { doc } = new MathEngine().process(fakeDoc(["x = 5", "x =", "x =>"]))
    expect(doc.errors.size).toBe(1)
    expect([...doc.results.values()][0].type).toBe("error")
  })

  it("does not leak a previous value after a failed reassignment", () => {
    const { doc } = new MathEngine().process(fakeDoc(["x = 5", "x = missing + 1", "x * 2 =>"]))
    expect(doc.variables.x).toBeUndefined()
    expect([...doc.results.values()][0].type).toBe("error")
  })

  it("reports unfinished function bodies", () => {
    const { doc } = new MathEngine().process(fakeDoc(["f(x) =", "x * 2"]))
    expect([...doc.errors.values()].join(" ")).toMatch(/end/i)
  })

  it("returns same snapshot when fullText unchanged", () => {
    const engine = new MathEngine({
      showSteps: false,
    })
    const d = fakeDoc(["a = 1", "b = a + 1 =>"])
    const r1 = engine.process(d)
    const engine2 = new MathEngine({
      showSteps: false,
    })
    const r2 = engine2.process(d, r1.cache)
    expect(r2.cache).toBe(r1.cache)
  })
})

it("keeps cached and fresh evaluations identical through a deterministic edit sequence", () => {
  const lines = ["x = 2", "a = f(x)", "a =>", "f(t) = t * 2", "// note"]
  let cached = new MathEngine().process(fakeDoc(lines))
  const choices = [
    "x = 3",
    "a = f(x)",
    "a =>",
    "f(t) = t * 4",
    "// note",
    "x = missing",
    "x == 3 =>",
    "f(t) =",
    "end",
    "x += 2",
  ]
  let seed = 12345
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed
  }
  for (let i = 0; i < 150; i++) {
    lines[random() % lines.length] = choices[random() % choices.length]
    const doc = fakeDoc(lines)
    cached = new MathEngine().process(doc, cached.cache)
    const fresh = new MathEngine().process(doc)
    expect(cached.doc, `edit ${i}: ${lines.join(" | ")}`).toEqual(fresh.doc)
    expect(cached.cache.scopes).toEqual(fresh.cache.scopes)
  }
})

it("preserves the rest of a multiline function after an inline comment", () => {
  const { doc } = new MathEngine().process(fakeDoc(["f(x) =", "x // input", "+ 2 # offset", "end", "f(3) =>"]))
  expect([...doc.results.values()][0].value).toBe(5)
})

it.each(["f(x, x) = x", "f(x,) = x", "f(2) = 3"])(
  "surfaces malformed function parameters without crashing the notebook: %s",
  (line) => {
    const { doc } = new MathEngine().process(fakeDoc([line, "2 + 2 =>"]))
    expect(doc.errors.size).toBe(1)
    expect([...doc.results.values()][0].value).toBe(4)
  },
)
