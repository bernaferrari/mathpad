/**
 * Golden suite — the shipped welcome notebook and templates evaluate end to
 * end through MathEngine (the same path the editor uses). Guards against
 * assignments evaluated without scope and `f(x) =>` read as a definition.
 */
import { describe, expect, it } from "vitest"
import { MathEngine } from "../lib/math-engine"
import { KILLER_TEMPLATES } from "../lib/documents/templates"
import { WELCOME_HTML } from "../lib/documents/welcome"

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

function htmlLines(html: string) {
  return html
    .split(/<\/p>|<br\s*\/?>|<\/h\d>|<\/li>|<\/pre>/)
    .map((s) =>
      s
        .replace(/<[^>]+>/g, "")
        .replace(/&gt;/g, ">")
        .replace(/&lt;/g, "<")
        .replace(/&amp;/g, "&")
        .trim(),
    )
    .filter(Boolean)
}

/** Map of `=>` line text → evaluated result for a document. */
function evalHtml(html: string) {
  const lines = htmlLines(html)
  const engine = new MathEngine({
    showSteps: false,
    normalizeToSI: false,
    engine: "native",
  })
  const { doc } = engine.process(fakeDoc(lines))
  const out = new Map<string, any>()
  let pos = 0
  for (const line of lines) {
    if (line.includes("=>") && !line.startsWith("//"))
      out.set(line, doc.results.get(pos) ?? doc.errors.get(pos) ?? null)
    pos += line.length + 1
  }
  return out
}

function valueOf(results: Map<string, any>, prefix: string) {
  const key = [...results.keys()].find((k) => k.startsWith(prefix))
  expect(key, `line starting with "${prefix}"`).toBeDefined()
  const r = results.get(key!)
  expect(r?.type, `${key} → ${JSON.stringify(r)}`).toBe("number")
  return r.value as number
}

describe("golden templates — every => line produces a number", () => {
  const docs: [string, string][] = [
    ["welcome", WELCOME_HTML],
    ...KILLER_TEMPLATES.map((t) => [t.id, t.html] as [string, string]),
  ]

  it.each(docs)("%s", (_id, html) => {
    const results = evalHtml(html)
    expect(results.size).toBeGreaterThan(0)
    for (const [line, r] of results) {
      expect(r?.type, `${line} → ${JSON.stringify(r)}`).toBe("number")
    }
  })
})

describe("golden templates — known values", () => {
  it("welcome notebook", () => {
    const r = evalHtml(WELCOME_HTML)
    expect(valueOf(r, "total =")).toBe(50)
    expect(valueOf(r, "avg =")).toBe(88.5)
    expect(valueOf(r, "f(5)")).toBe(26)
  })

  it("monthly budget", () => {
    const tpl = KILLER_TEMPLATES.find((t) => t.id === "monthly-budget")!
    const r = evalHtml(tpl.html)
    expect(valueOf(r, "income =")).toBe(5600)
    expect(valueOf(r, "spend =")).toBe(2520)
    expect(valueOf(r, "left =")).toBe(3080)
    expect(valueOf(r, "save_rate =")).toBeCloseTo(0.55)
  })
})
