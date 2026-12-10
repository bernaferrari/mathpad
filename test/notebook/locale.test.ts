import { afterEach, describe, expect, it } from "vitest"
import { MathEngine } from "../../lib/math-engine"
import { fencedLines } from "../../lib/notebook/diagrams"
import { CHEATSHEET } from "../../lib/notebook/cheatsheet"
import { formatNumber, formatResult, formatValue } from "../../lib/notebook/format"
import { toLatex } from "../../lib/notebook/latex"
import {
  decimalMarkOf,
  delocalize,
  localizeNumberText,
  localizeSource,
  resolveNumberStyle,
  setNumberStyle,
} from "../../lib/notebook/locale"
import { TEMPLATES } from "../../lib/notebook/templates"

const NNBSP = " "
const comma = () => setNumberStyle({ locale: "pt-BR", decimal: "," })
afterEach(() => setNumberStyle({ locale: "en-US", decimal: "." }))

describe("detecting the decimal mark", () => {
  it("follows the browser language", () => {
    expect(decimalMarkOf("en-US")).toBe(".")
    expect(decimalMarkOf("pt-BR")).toBe(",")
    expect(decimalMarkOf("de-DE")).toBe(",")
    expect(decimalMarkOf("ja-JP")).toBe(".")
  })

  it("lets the student override it", () => {
    expect(resolveNumberStyle("auto", "fr-FR").decimal).toBe(",")
    expect(resolveNumberStyle(".", "fr-FR")).toEqual({ locale: "en-US", decimal: "." })
    expect(resolveNumberStyle(",", "en-US")).toEqual({ locale: "de-DE", decimal: "," })
    expect(resolveNumberStyle(",", "es-ES")).toEqual({ locale: "es-ES", decimal: "," })
  })
})

describe("reading comma-decimal input", () => {
  it("treats digit,digit as a decimal and ; as a separator", () => {
    expect(delocalize("x = 3,5", ",")).toBe("x = 3.5")
    expect(delocalize("[1,5; 2; 3,25]", ",")).toBe("[1.5, 2, 3.25]")
    expect(delocalize("round(x; 2)", ",")).toBe("round(x, 2)")
  })

  it("keeps comma-space separators and quoted text", () => {
    expect(delocalize("[1, 2, 3]", ",")).toBe("[1, 2, 3]")
    expect(delocalize('solve("x;1,5")', ",")).toBe('solve("x;1,5")')
  })

  it("never changes length (editor positions stay aligned)", () => {
    for (const s of ["a = 1,5; b", "[1,5;2]", "f(1;2,5) =>"]) expect(delocalize(s, ",").length).toBe(s.length)
  })

  it("is a no-op in point mode", () => {
    expect(delocalize("[1,2]; 3,5", ".")).toBe("[1,2]; 3,5")
  })

  it("writes dragged numbers back in the student's style", () => {
    expect(localizeNumberText("12.75", ",")).toBe("12,75")
    expect(localizeNumberText("12.75", ".")).toBe("12.75")
  })
})

describe("showing answers in comma mode", () => {
  it("formats decimals, groups and exponents", () => {
    comma()
    expect(formatNumber(3.10686)).toBe("3,1069")
    expect(formatNumber(1234.5)).toBe(`1${NNBSP}234,5`)
    expect(formatNumber(-2.5)).toBe("−2,5")
    expect(formatNumber(6.02e23)).toBe("6,02 × 10²³")
  })

  it("separates list items with ;", () => {
    comma()
    expect(formatValue([1.5, 2])).toBe("[1,5; 2]")
  })

  it("exports LaTeX with {,} decimals and thin-space groups", () => {
    comma()
    expect(toLatex("12,5 × 4")).toBe("12{,}5 \\times 4")
    expect(toLatex(`1${NNBSP}234,5`)).toBe("1\\,234{,}5")
  })
})

function evaluateAll(text: string) {
  // As a comma-mode student sees it, then as the engine reads it.
  const raw = localizeSource(text, ",").split("\n")
  const fenced = fencedLines(raw)
  const lines = raw.map((l, i) => (fenced.has(i) ? "" : delocalize(l, ",")))
  const nodes = lines.map((t) => ({ type: { name: "paragraph" }, textContent: t }))
  const doc = {
    textContent: lines.join("\n"),
    descendants(fn: (n: any, pos: number) => void) {
      let pos = 0
      for (const n of nodes) {
        fn(n, pos)
        pos += n.textContent.length + 2
      }
    },
  }
  const { doc: out } = new MathEngine({ showSteps: false }).process(doc)
  return { out, lines }
}

describe("comma mode keeps every starter and example working", () => {
  it.each(TEMPLATES.map((t) => [t.id, t.text]))("template %s", (_id, text) => {
    const { out } = evaluateAll(text)
    expect([...out.errors.values()]).toEqual([])
    for (const r of out.results.values()) expect(r.type, String(r.value)).not.toBe("error")
  })

  it.each(CHEATSHEET.flatMap((s) => s.examples.map((e) => [e.code])))("example %s", (code) => {
    const { out } = evaluateAll(code)
    expect([...out.errors.values()]).toEqual([])
    for (const r of out.results.values()) expect(r.type, String(r.value)).not.toBe("error")
  })

  it("a comma-decimal notebook computes and displays correctly", () => {
    comma()
    const { out } = evaluateAll("preco = 12,50\nqtd = 4\ntotal = preco * qtd =>\nmedia = mean([7,5; 8; 9,5]) =>")
    const shown = [...out.results.values()].map(formatResult)
    expect(shown).toEqual(["50", "8,3333"])
  })
})

describe("writing starters in the student's style", () => {
  it("rewrites numbers and separators on math lines only", () => {
    expect(localizeSource("price = 12.50\nscores = [88, 92]\nround(3.14159, 2) =>", ",")).toBe(
      "price = 12,50\nscores = [88; 92]\nround(3,14159; 2) =>",
    )
    expect(localizeSource("// Notes keep 3.5, commas\n# Lab 2.1", ",")).toBe("// Notes keep 3.5, commas\n# Lab 2.1")
    expect(localizeSource('solve("x^2 = 2.5, x")', ",")).toBe('solve("x^2 = 2.5, x")')
    expect(localizeSource("x = 1.5, y", ".")).toBe("x = 1.5, y")
    // Idempotent: text already in comma style is unchanged
    expect(localizeSource("m = mean([7,5; 8; 9,25])", ",")).toBe("m = mean([7,5; 8; 9,25])")
  })
})
