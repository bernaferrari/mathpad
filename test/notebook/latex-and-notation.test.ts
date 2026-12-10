import { describe, it, expect } from "vitest"
import { toLatex, workToLatex, notebookToLatex } from "../../lib/notebook/latex"
import { typesetLine, typesetInlineMath } from "../../lib/notebook/mathml"
import { findInlineMath, lineKind, type LineOutcome } from "../../lib/notebook/lines"
import { notebookToMarkdown } from "../../lib/notebook/export"

const ctx = { decimal: "." as const, variables: new Set<string>() }

describe("AST LaTeX emitter", () => {
  it("builds fractions, roots, and nested exponents", () => {
    expect(toLatex("(a + b) / (2 * g)")).toBe("\\frac{a + b}{2 \\times g}")
    expect(toLatex("sqrt(x + (y + 1))")).toContain("\\sqrt{")
    expect(toLatex("e^(x^(n+1))")).toBe("e^{x^{n + 1}}")
    expect(toLatex("v0^2 / 2")).toBe("\\frac{v_{0}^{2}}{2}")
  })

  it("typesets matrices and indexed operators", () => {
    expect(toLatex("[[1, 2], [3, 4]]")).toBe("\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}")
    expect(toLatex("sum(i^2, i, 1, n)")).toBe("\\sum_{i=1}^{n} i^{2}")
    expect(toLatex("prod(k, k, 1, n)")).toBe("\\prod_{k=1}^{n} k")
    expect(toLatex("integrate(x^2, x, 0, 1)")).toBe("\\int_{0}^{1} x^{2} \\, dx")
    expect(toLatex("deriv(x^2, x)")).toBe("\\frac{d}{dx}\\left(x^{2}\\right)")
    expect(toLatex("deriv(x^2, x, 3)")).toBe("\\left.\\frac{d}{dx}\\left(x^{2}\\right)\\right|_{x=3}")
  })

  it("typesets piecewise as cases", () => {
    expect(toLatex("piecewise(0, x == 0, 1/x, x > 0, -1)")).toBe(
      "\\begin{cases} 0 & \\text{if } x = 0 \\\\ \\frac{1}{x} & \\text{if } x > 0 \\\\ -1 & \\text{otherwise} \\end{cases}",
    )
  })

  it("typesets units, conversions, and quantities", () => {
    expect(toLatex("5 km")).toBe("5\\,\\mathrm{km}")
    expect(toLatex("5 km in miles")).toBe("5\\,\\mathrm{km} \\text{ in } \\mathrm{miles}")
  })

  it("keeps multi-part solutions and never throws on prose", () => {
    expect(toLatex("x = 3 or x = 2")).toBe("x = 3 \\quad\\text{or}\\quad x = 2")
    expect(toLatex("x = 1, y = 2, z = 3")).toBe("x = 1,\\; y = 2,\\; z = 3")
    expect(() => toLatex("almost there…")).not.toThrow()
  })
})

describe("workToLatex escaping", () => {
  it("escapes LaTeX specials in step notes", () => {
    const tex = workToLatex({
      equations: true,
      steps: ["x = 5"],
      notes: ["50% of a_b & c #d $e"],
    } as any)
    expect(tex).toContain("\\text{50\\% of a\\_b \\& c \\#d \\$e}")
  })
})

describe("notebookToLatex diagrams, images, and prose", () => {
  it("emits diagram placeholders instead of dropping them", () => {
    const text = ["```mermaid", "graph TD", "```"].join("\n")
    const tex = notebookToLatex("t", text, [])
    expect(tex).toContain("% Diagram (mermaid) omitted in LaTeX export")
    expect(tex).toContain("[Diagram omitted — see MathPad notebook]")
    expect((tex.match(/```/g) || []).length).toBe(0) // no raw fence lines leak through
  })

  it("emits image placeholders with captions", () => {
    const tex = notebookToLatex("t", "![setup](https://example.com/a.png)", [])
    expect(tex).toContain("\\begin{figure}[h]")
    expect(tex).toContain("\\caption{setup}")
    expect(tex).toContain("% Image: setup (https://example.com/a.png)")
  })

  it("converts inline math and markdown in notes", () => {
    const tex = notebookToLatex("t", "// The area is $A = pi * r^2$ and **bold** / *italic* / `code` text", [])
    expect(tex).toContain("$A = \\pi \\times r^{2}$")
    expect(tex).toContain("\\textbf{bold}")
    expect(tex).toContain("\\textit{italic}")
    expect(tex).toContain("\\texttt{code}")
  })

  it("strips newlines from the title comment", () => {
    const tex = notebookToLatex("one\ntwo", "", [])
    expect(tex).toContain("% Exported from MathPad — one two")
  })
})

describe("structured MathML", () => {
  it("renders sum/prod with munderover and aligned number indices", () => {
    const out = typesetLine("sum(i^2, i, 1, 5) =>", ctx)!
    expect(out.mathml).toContain("<munderover>")
    expect(out.mathml).toContain("∑")
    // numbers 2, 1, 5 stay draggable in source order
    expect(out.numbers.length).toBe(3)
    // data-np-k indexes the source-ordered numbers array: k=0 is the `2` in
    // i^2 (emitted first even though the bounds render before the expr visually)
    expect(out.numbers.map((n) => n.text)).toEqual(["2", "1", "5"])
    expect(out.mathml).toContain('<mn data-np-k="0">2</mn>')
    expect(out.mathml).toContain('<mn data-np-k="1">1</mn>')
    expect(out.mathml).toContain('<mn data-np-k="2">5</mn>')
  })

  it("renders prod with munderover", () => {
    const out = typesetLine("prod(k, k, 1, n) =>", ctx)!
    expect(out.mathml).toContain("<munderover>")
    expect(out.mathml).toContain("∏")
  })

  it("renders integrals with msubsup and deriv as a fraction", () => {
    const int4 = typesetLine("integrate(x^2, x, 0, 1) =>", ctx)!
    expect(int4.mathml).toContain("<msubsup>")
    expect(int4.mathml).toContain("∫")
    const int2 = typesetLine("integrate(x^2, x) =>", ctx)!
    expect(int2.mathml).toContain("∫")
    expect(int2.mathml).not.toContain("<msubsup>")
    const d = typesetLine("deriv(x^2, x) =>", ctx)!
    expect(d.mathml).toContain("<mfrac><mi>d</mi>")
  })

  it("renders piecewise as a table", () => {
    const out = typesetLine("piecewise(0, x == 0, 1/x, x > 0, -1) =>", ctx)!
    expect(out.mathml).toContain(`<mtable class="np-cases-table">`)
    expect(out.mathml).toContain("otherwise")
  })

  it("typesets inline math expressions", () => {
    const ml = typesetInlineMath("A = pi * r^2", ctx)
    expect(ml).toBeTruthy()
    expect(ml).toContain("π")
    expect(ml).toContain("<msup>")
    expect(typesetInlineMath("x^2 + 1", ctx)).toContain("<msup>")
    expect(typesetInlineMath("((broken", ctx)).toBeNull()
  })
})

describe("inline math scanner and lineKind", () => {
  it("finds math spans but never currency", () => {
    expect(findInlineMath("The area is $A = pi * r^2$.")).toHaveLength(1)
    expect(findInlineMath("Price is $5 or $10")).toHaveLength(0)
    expect(findInlineMath("Use ${var} here")).toHaveLength(0)
    expect(findInlineMath("Compute $x^2 + 1$ for positive $x$.")).toHaveLength(2)
    expect(findInlineMath("cost is $12.50 total")).toHaveLength(0)
  })

  it("classifies prose with inline math as notes", () => {
    expect(lineKind("The area is $A = pi * r^2$.")).toBe("note")
    expect(lineKind("Compute $x^2 + 1$ for positive $x$.")).toBe("note")
    expect(lineKind("$5 + $10 =>")).toBe("math")
    expect(lineKind("$5 in eur")).toBe("math")
    expect(lineKind("x^2 + 1")).toBe("math")
  })
})

describe("markdown export with inline math", () => {
  it("converts $...$ spans in notes to latex", () => {
    const text = "// The area is $A = pi * r^2$ exactly"
    const md = notebookToMarkdown(text, [])
    expect(md).toContain("$A = \\pi \\times r^{2}$")
    expect(md).toContain("The area is")
  })

  it("keeps math lines as $$ blocks", () => {
    const outcomes: LineOutcome[] = [{ line: 0, kind: "math" }]
    const md = notebookToMarkdown("x^2 + 1 =>", outcomes)
    expect(md).toContain("$$x^{2} + 1$$")
  })
})

describe("currency-safe notes and compound units", () => {
  it("does not treat currency amounts as inline math in notes", () => {
    const doc = notebookToLatex("t", "// Costs $5 and $3", [{ line: 0, kind: "note" }] as any)
    expect(doc).toContain("Costs \\$5 and \\$3")
    expect(doc).not.toContain("$5 and $3$")
  })
  it("still converts genuine inline math in notes", () => {
    const doc = notebookToLatex("t", "// Area is $A = pi * r^2$ here", [{ line: 0, kind: "note" }] as any)
    expect(doc).toContain("$A = \\pi \\times r^{2}$")
  })
  it("emits balanced latex for parenthesized compound units", () => {
    const out = toLatex("10 J/(kg*K)")
    expect(out).not.toContain("\\mathrm{(}")
    expect(out).not.toContain("\\mathrm{(kg}")
    // balanced braces
    let depth = 0
    for (const ch of out) {
      if (ch === "{") depth++
      if (ch === "}") depth--
      expect(depth).toBeGreaterThanOrEqual(0)
    }
    expect(depth).toBe(0)
  })
})

describe("second-audit latex export fixes", () => {
  it("exports norm as \\|...\\| with optional subscript", () => {
    expect(toLatex("norm([3, 4])")).toBe("\\left\\|\\left[3, 4\\right]\\right\\|")
    expect(toLatex("norm([3, 4], 1)")).toBe("\\left\\|\\left[3, 4\\right]\\right\\|_{1}")
  })
  it("exports nCr as binom", () => {
    expect(toLatex("nCr(5, 2)")).toBe("\\binom{5}{2}")
  })
  it("does not emit stray \\mathrm{} for compound units with parentheses", () => {
    const tex = toLatex("25 J/(kg*K)")
    expect(tex).not.toContain("\\mathrm{}")
    expect(tex).toContain("\\mathrm{J}")
  })
  it("equationLatex ignores ==, !=, <=, >= when splitting", () => {
    // a quoted equation with a single = still round-trips through solve
    expect(toLatex('solve("2x + 3 = 11")')).toContain("2x + 3 = 11")
  })
})
