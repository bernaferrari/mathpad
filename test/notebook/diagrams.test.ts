import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { fencedLines, findFences, interpolate } from "../../lib/notebook/diagrams"

describe("finding diagrams", () => {
  const lines = [
    "x = 2",
    "```mermaid",
    "flowchart LR",
    "  A ==> B",
    "```",
    "y = x * 3 =>",
    "```diagram",
    "pie",
    '  "a" : 1',
  ]
  it("finds closed and unclosed fences", () => {
    expect(findFences(lines)).toEqual([
      { start: 1, end: 4, closed: true, source: "flowchart LR\n  A ==> B" },
      { start: 6, end: 8, closed: false, source: 'pie\n  "a" : 1' },
    ])
  })
  it("marks fenced lines so they're never evaluated as math", () => {
    expect([...fencedLines(lines)]).toEqual([1, 2, 3, 4, 6, 7, 8])
  })
  it("ignores other code fences", () => {
    expect(findFences(["```js", "let a = 1", "```"])).toEqual([])
  })
})

describe("live values in diagrams", () => {
  const scope = { rent: 650, food: 280.5, name: 5 }
  const ev = (expr: string) => {
    const r = evaluateExpression(expr, scope)
    return r.type === "error" ? { error: String(r.value) } : { value: r.value }
  }
  it("fills ${expr} with plain numbers Mermaid can parse", () => {
    expect(interpolate('pie\n  "Rent" : ${rent}\n  "Food" : ${food}\n  "Both" : ${rent + food}', ev).source).toBe(
      'pie\n  "Rent" : 650\n  "Food" : 280.5\n  "Both" : 930.5',
    )
  })
  it("preserves integers and expands exponents into numbers the pie renderer accepts", async () => {
    const result = interpolate('pie\n  "Exact" : ${exact}\n  "Small" : ${small}\n  "Large" : ${large}', (ev) => ({
      value: { exact: 123456789012345, small: 1e-7, large: 1e21 }[ev],
    }))
    expect(result.problems).toEqual([])
    expect(result.source).toBe(
      'pie\n  "Exact" : 123456789012345\n  "Small" : 0.0000001\n  "Large" : 1000000000000000000000',
    )
    const { renderAsync } = await import("pele/lazy")
    expect((await renderAsync(result.source)).svg).toContain("<svg")
  })

  it("keeps quantity labels plain and reports unsupported values", () => {
    const values: Record<string, unknown> = {
      distance: { __custom_type: "quantity", val: 1e-7, unit: "m" },
      complex: { __custom_type: "complex", re: 1, im: 2 },
      display: { __custom_type: "display", text: "table" },
      record: { x: 1 },
      date: new Date(0),
    }
    const result = interpolate("A[${distance}] B[${complex}] C[${display}] D[${record}] E[${date}]", (expr) => ({
      value: values[expr],
    }))
    expect(result.source).toBe("A[0.0000001 m] B[?] C[?] D[?] E[?]")
    expect(result.problems.map(({ expr }) => expr)).toEqual(["complex", "display", "record", "date"])
  })

  it("reports what it couldn't compute", () => {
    const r = interpolate("A[${nope * 2}]", ev)
    expect(r.source).toBe("A[?]")
    expect(r.problems).toEqual([{ expr: "nope * 2", message: "Undefined variable: nope" }])
  })
})

describe("every shipped diagram draws", async () => {
  const { MathEngine } = await import("../../lib/math-engine")
  const { ScopeReader } = await import("../../lib/math/scope-history")
  const { TEMPLATES } = await import("../../lib/notebook/templates")
  const { CHEATSHEET } = await import("../../lib/notebook/cheatsheet")
  const { renderAsync } = await import("pele/lazy")

  const sources = [
    ...TEMPLATES.map((t) => [`template ${t.id}`, t.text] as const),
    ...CHEATSHEET.flatMap((s) => s.examples.map((e) => [`cheatsheet ${e.note}`, e.code] as const)),
  ].filter(([, text]) => findFences(text.split("\n")).length > 0)

  it("there are diagrams to check", () => expect(sources.length).toBeGreaterThan(2))

  it.each(sources)("%s", async (_name, text) => {
    const lines = text.split("\n")
    const fenced = fencedLines(lines)
    const nodes = lines.map((t, i) => ({ type: { name: "paragraph" }, textContent: fenced.has(i) ? "" : t }))
    const doc = {
      textContent: nodes.map((n) => n.textContent).join("\n"),
      descendants(fn: (n: any, pos: number) => void) {
        let pos = 0
        for (const n of nodes) {
          fn(n, pos)
          pos += n.textContent.length + 2
        }
      },
    }
    const { cache } = new MathEngine({ showSteps: false }).process(doc)
    const scopes = new ScopeReader(cache.scopes)
    for (const fence of findFences(lines)) {
      const scope = scopes.at(fence.start - 1)
      const { source, problems } = interpolate(fence.source, (expr) => {
        const r = evaluateExpression(expr, scope?.variables ?? {}, false, scope?.functions ?? {})
        return r.type === "error" ? { error: String(r.value) } : { value: r.value }
      })
      expect(problems).toEqual([])
      const r = await renderAsync(source, { images: false })
      expect(r.svg).toContain("<svg")
    }
  })
})
