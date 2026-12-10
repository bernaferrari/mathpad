/**
 * Golden suite — every starter notebook and every cheatsheet example evaluates
 * end to end through MathEngine (the same path the editor uses). A template
 * that shows an error or a wrong number is a broken first impression.
 */
import { describe, expect, it } from "vitest"
import { MathEngine } from "../../lib/math-engine"
import { TEMPLATES, WELCOME, templateById } from "../../lib/notebook/templates"
import { CHEATSHEET } from "../../lib/notebook/cheatsheet"
import { formatResult } from "../../lib/notebook/format"
import { fencedLines } from "../../lib/notebook/diagrams"

function fakeDoc(lines: string[]) {
  const nodes = lines.map((text) => ({ type: { name: "paragraph" }, textContent: text }))
  return {
    textContent: lines.join("\n"),
    descendants(fn: (node: any, pos: number) => void) {
      let pos = 0
      for (const n of nodes) {
        fn(n, pos)
        pos += n.textContent.length + 2
      }
    },
  }
}

/** `=>` line → shown answer (or `ERROR: …`). */
function run(text: string) {
  // Like the editor: diagram lines are drawn, not evaluated.
  const fenced = fencedLines(text.split("\n"))
  const lines = text.split("\n").map((l, i) => (fenced.has(i) ? "" : l))
  const { doc } = new MathEngine({ showSteps: false }).process(fakeDoc(lines))
  const out = new Map<string, string>()
  let pos = 0
  for (const line of lines) {
    const err = doc.errors.get(pos)
    const res = doc.results.get(pos)
    if (err) out.set(line, `ERROR: ${err}`)
    else if (line.includes("=>") && !line.trim().startsWith("//")) {
      out.set(line, !res ? "MISSING" : res.type === "error" ? `ERROR: ${res.value}` : formatResult(res))
    }
    pos += line.length + 2
  }
  return out
}

function answer(results: Map<string, string>, prefix: string) {
  const key = [...results.keys()].find((k) => k.trim().startsWith(prefix))
  expect(key, `line starting with "${prefix}"`).toBeDefined()
  return results.get(key!)
}

describe("templates — no line shows an error", () => {
  it.each(TEMPLATES.map((t) => [t.id, t.text]))("%s", (_id, text) => {
    for (const [line, shown] of run(text)) {
      expect(shown, line).not.toMatch(/^(ERROR|MISSING)/)
    }
  })
})

describe("cheatsheet — every example works when inserted", () => {
  const examples = CHEATSHEET.flatMap((s) => s.examples.map((e) => [`${s.title}: ${e.code}`, e.code]))
  it.each(examples)("%s", (_label, code) => {
    for (const [line, shown] of run(code)) {
      expect(shown, line).not.toMatch(/^(ERROR|MISSING)/)
    }
  })
})

describe("templates — known answers", () => {
  it("welcome", () => {
    const r = run(WELCOME.text)
    expect(answer(r, "total =")).toBe("50.00 USD")
    expect(answer(run(WELCOME.text.replace("qty = 4", "qty = 5")), "total =")).toBe("62.50 USD")
  })

  it("projectile motion reports height, range and time with units", () => {
    const projectile = templateById("projectile")
    expect(projectile).toBeDefined()
    const results = run(projectile!.text)
    expect(answer(results, "peak =")).toBe("10.1925 m")
    expect(answer(results, "range =")).toBe("48.5879 m")
    expect(answer(results, "flight =")).toBe("2.883 s")
  })

  it("budget", () => {
    const r = run(TEMPLATES.find((t) => t.id === "budget")!.text)
    expect(answer(r, "income =")).toBe("1,400")
    expect(answer(r, "spending =")).toBe("1,145")
    expect(answer(r, "left =")).toBe("255")
  })

  it("algebra", () => {
    const r = run(TEMPLATES.find((t) => t.id === "algebra")!.text)
    expect(answer(r, "f(10)")).toBe("23")
    expect(answer(r, 'solve("2x + 3 = 11")')).toBe("4")
    expect(answer(r, "root1 =")).toBe("2")
    expect(answer(r, "root2 =")).toBe("1")
  })

  it("units", () => {
    const r = run(TEMPLATES.find((t) => t.id === "units")!.text)
    expect(answer(r, "100 C in F")).toBe("212 °F")
    expect(answer(r, "90 minutes in hours")).toBe("1.5 hours")
  })
})
