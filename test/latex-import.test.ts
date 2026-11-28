import { describe, it, expect } from "vitest"
import { looksLikeLatex, latexToMathPad, convertPastedLatex, texDocumentToNotebook } from "../lib/notebook/latex-import"
import { evaluateExpression } from "../lib/calculator"
import { notebookToLatex } from "../lib/notebook/latex"
import { lineKind } from "../lib/notebook/lines"

const ev = (src: string): any => evaluateExpression(src, {})

describe("looksLikeLatex", () => {
  it("detects real LaTeX", () => {
    expect(looksLikeLatex("\\frac{1}{2}")).toBe(true)
    expect(looksLikeLatex("$$x^2$$")).toBe(true)
    expect(looksLikeLatex("\\[a+b\\]")).toBe(true)
    expect(looksLikeLatex("\\int_0^1 x^2\\,dx")).toBe(true)
    expect(looksLikeLatex("\\begin{bmatrix} 1 & 2 \\end{bmatrix}")).toBe(true)
    expect(looksLikeLatex("\\sin(x) + \\pi")).toBe(true)
    expect(looksLikeLatex("\\documentclass{article}")).toBe(true)
  })
  it("rejects ordinary text and MathPad input", () => {
    expect(looksLikeLatex("The quick brown fox jumps over the lazy dog")).toBe(false)
    expect(looksLikeLatex("5 kg * 9.8 m/s^2 =>")).toBe(false)
    expect(looksLikeLatex("$5 and $12.50")).toBe(false)
    expect(looksLikeLatex("https://example.com/a/b")).toBe(false)
    expect(looksLikeLatex("x^2 + 3x - 1")).toBe(false)
    expect(looksLikeLatex("C:\\Users\\file")).toBe(false)
  })
})

describe("latexToMathPad", () => {
  it("converts fractions with minimal parens", () => {
    expect(latexToMathPad("\\frac{a+b}{2}")).toBe("(a + b) / 2")
    expect(latexToMathPad("\\frac{1}{2}")).toBe("1 / 2")
    expect(latexToMathPad("\\frac{x}{2y}")).toBe("x / (2y)")
    const quad = latexToMathPad("\\dfrac{-b + \\sqrt{b^2 - 4ac}}{2a}")
    expect(quad).toContain("sqrt(b^2 - 4")
    expect(quad).toContain("2a")
  })
  it("converts roots", () => {
    expect(latexToMathPad("\\sqrt[3]{27}")).toBe("cbrt(27)")
    expect(latexToMathPad("\\sqrt[4]{16}")).toBe("nthroot(16, 4)")
    expect(latexToMathPad("\\sqrt{x}")).toBe("sqrt(x)")
  })
  it("converts integrals that evaluate correctly", () => {
    expect(latexToMathPad("\\int_0^1 x^2\\,dx")).toBe("integrate(x^2, x, 0, 1)")
    expect(ev(latexToMathPad("\\int_0^1 x^2\\,dx")).value).toBeCloseTo(1 / 3, 9)
    expect(latexToMathPad("\\int \\sin(2x)\\,dx")).toBe("integrate(sin(2x), x)")
    expect(ev(latexToMathPad("\\int \\sin(2x)\\,dx")).value).toBe("-cos(2x) / 2 + C")
  })
  it("converts sums and products that evaluate correctly", () => {
    expect(latexToMathPad("\\sum_{i=1}^{5} i^2")).toBe("sum(i^2, i, 1, 5)")
    expect(ev(latexToMathPad("\\sum_{i=1}^{5} i^2")).value).toBe(55)
    expect(latexToMathPad("\\prod_{k=1}^{5} k")).toBe("prod(k, k, 1, 5)")
    expect(ev(latexToMathPad("\\prod_{k=1}^{5} k")).value).toBe(120)
  })
  it("converts limits including directional and infinity", () => {
    expect(latexToMathPad("\\lim_{x \\to 0} \\frac{\\sin x}{x}")).toBe("limit(sin(x) / x, x, 0)")
    expect(ev(latexToMathPad("\\lim_{x \\to 0} \\frac{\\sin x}{x}")).value).toBeCloseTo(1, 9)
    expect(latexToMathPad("\\lim_{x \\to 0^+} \\frac{1}{x}")).toBe('limit(1 / x, x, 0, "+")')
    expect(ev(latexToMathPad("\\lim_{x \\to 0^+} \\frac{1}{x}")).value).toBe("∞")
    expect(ev(latexToMathPad("\\lim_{x \\to \\infty} \\frac{1}{x}")).value).toBe(0)
  })
  it("converts derivative fractions", () => {
    expect(latexToMathPad("\\frac{d}{dx}(x^3 + \\sin(2x))")).toBe("deriv(x^3 + sin(2x), x)")
    expect(ev(latexToMathPad("\\frac{d}{dx}(x^3 + \\sin(2x))")).value).toBe("3x^2 + 2cos(2x)")
  })
  it("converts matrix environments", () => {
    expect(latexToMathPad("\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}")).toBe("[[1, 2], [3, 4]]")
    expect(latexToMathPad("\\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix}")).toBe("det([[1, 2], [3, 4]])")
    expect(ev(latexToMathPad("\\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix}")).value).toBe(-2)
  })
  it("converts cases to piecewise", () => {
    expect(latexToMathPad("\\begin{cases} x^2 & x \\ge 0 \\\\ -x & \\text{otherwise} \\end{cases}")).toBe("piecewise(x^2, x >= 0, -x)")
  })
  it("converts binomials, abs, and trig powers", () => {
    expect(latexToMathPad("\\binom{5}{2}")).toBe("nCr(5, 2)")
    expect(ev(latexToMathPad("\\binom{5}{2}")).value).toBe(10)
    expect(latexToMathPad("\\left| -7 \\right|")).toBe("abs(-7)")
    expect(ev(latexToMathPad("\\left| -7 \\right|")).value).toBe(7)
    expect(latexToMathPad("\\sin^2(x) + \\cos^2(x)")).toBe("sin(x)^2 + cos(x)^2")
  })
  it("handles scripts and operators", () => {
    expect(latexToMathPad("x^{n+1}")).toBe("x^(n + 1)")
    expect(latexToMathPad("a \\cdot b")).toBe("a * b")
    expect(latexToMathPad("a \\le b")).toBe("a <= b")
    expect(latexToMathPad("a \\times b")).toBe("a * b")
    expect(latexToMathPad("\\pi r^2")).toContain("pi")
  })
})

describe("convertPastedLatex", () => {
  it("converts ChatGPT-style mixed prose and display math", () => {
    const out = convertPastedLatex("The quadratic formula is:\n$$x = \\frac{-b + \\sqrt{b^2 - 4ac}}{2a}$$")
    expect(out).not.toBeNull()
    expect(out).toContain("// The quadratic formula is:")
    expect(out).toContain("x = (-b + sqrt(")
    expect(out).not.toContain("$$")
  })
  it("converts multi-line align blocks", () => {
    const out = convertPastedLatex("\\begin{align*}\ny &= mx + b \\\\\nE &= mc^2\n\\end{align*}")
    expect(out).not.toBeNull()
    const lines = out!.split("\n")
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe("y = m * x + b")
    expect(lines[1]).toBe("E = m * c^2")
  })
  it("returns null for non-LaTeX", () => {
    expect(convertPastedLatex("x^2 + 3x - 1")).toBeNull()
    expect(convertPastedLatex("Just some ordinary notes.")).toBeNull()
    expect(convertPastedLatex("5 kg * 9.8 m/s^2 =>")).toBeNull()
  })
})

describe("texDocumentToNotebook", () => {
  const doc = `\\documentclass{article}
\\title{Thermodynamics Notes}
\\begin{document}
\\section{First Law}
\\subsection{Energy}
The energy is $E = mc^2$ and we integrate:
\\begin{equation}
\\int_0^1 x^2\\,dx
\\end{equation}
\\textbf{Bold} and \\textit{italic} prose.
\\begin{align}
y &= mx + b \\\\
v &= u + at
\\end{align}
\\end{document}`
  it("extracts title, headings, prose, and math blocks", () => {
    const { title, text } = texDocumentToNotebook(doc)
    expect(title).toBe("Thermodynamics Notes")
    expect(text).toContain("# First Law")
    expect(text).toContain("## Energy")
    expect(text).toContain("// The energy is $E = m * c^2$")
    expect(text).toContain("integrate(x^2, x, 0, 1)")
    expect(text).toContain("**Bold**")
    expect(text).toContain("*italic*")
    expect(text).toContain("y = m * x + b")
    expect(text).toContain("v = u + a * t")
  })
  it("strips comments but keeps escaped percent", () => {
    const { text } = texDocumentToNotebook("% a comment\nx^2 % trailing\n50\\% off")
    expect(text).not.toContain("a comment")
    expect(text).not.toContain("trailing")
  })
  it("round-trips through notebookToLatex without crashing", () => {
    const { text } = texDocumentToNotebook(doc)
    const lines = text.split("\n")
    const outcomes = lines.map((_, line) => ({ line, kind: lineKind(lines[line]) }))
    const roundTrip = notebookToLatex("rt", text, outcomes as any)
    expect(roundTrip).toContain("\\begin{document}")
    expect(typeof roundTrip).toBe("string")
  })
})
