import { describe, it, expect } from "vitest"
import {
  looksLikeLatex,
  latexToMathPad,
  convertPastedLatex,
  texDocumentToNotebook,
} from "../../lib/notebook/latex-import"
import { evaluateExpression } from "../../lib/calculator"
import { notebookToLatex, toLatex } from "../../lib/notebook/latex"
import { lineKind } from "../../lib/notebook/lines"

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
    expect(latexToMathPad("\\begin{cases} x^2 & x \\ge 0 \\\\ -x & \\text{otherwise} \\end{cases}")).toBe(
      "piecewise(x^2, x >= 0, -x)",
    )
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
  it("keeps meaningful postfix operators in math and in nested arguments", () => {
    expect(ev(latexToMathPad(String.raw`\frac{50\%}{2}`)).value).toBe(0.25)
    expect(ev(latexToMathPad(String.raw`\sqrt{9}+4!`)).value).toBe(27)
    expect(ev(latexToMathPad(String.raw`{2^3}^2`)).value).toBe(64)
  })

  it("preserves the whole paste when a nested expression cannot be converted", () => {
    const raw = String.raw`\frac{50?}{2}`
    expect(latexToMathPad(raw)).toBe(raw)
    expect(convertPastedLatex(raw)).toBeNull()
    expect(convertPastedLatex(String.raw`\sqrt{9}+\unsupported{4}`)).toBeNull()
    expect(texDocumentToNotebook(`$$${raw}$$`).text).toBe(`// ${raw}`)
  })

  it("keeps matrix separators inside a display or alignment row", () => {
    const matrix = String.raw`\begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}`
    expect(convertPastedLatex(`$$${matrix}$$`)).toBe("[[1, 2], [3, 4]]")
    expect(convertPastedLatex(String.raw`\begin{align}A &= ${matrix} \\ x &= 2\end{align}`)).toBe(
      "A = [[1, 2], [3, 4]]\nx = 2",
    )
  })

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

describe("braceless arguments, bases, and operator fixes", () => {
  it("converts braceless fractions and binomials digit by digit", () => {
    expect(latexToMathPad("\\frac12")).toBe("1 / 2")
    expect(latexToMathPad("\\frac 1 2")).toBe("1 / 2")
    expect(latexToMathPad("\\binom52")).toBe("nCr(5, 2)")
    expect((evaluateExpression(latexToMathPad("\\binom52")) as any).value).toBe(10)
  })
  it("converts braceless roots", () => {
    expect(latexToMathPad("\\sqrt2")).toBe("sqrt(2)")
    expect(latexToMathPad("\\sqrt x")).toBe("sqrt(x)")
    expect(latexToMathPad("\\sqrt[3]27")).toBe("cbrt(27)")
    expect((evaluateExpression(latexToMathPad("\\sqrt[3]27")) as any).value).toBe(3)
  })
  it("converts base-subscript logarithms", () => {
    expect(latexToMathPad("\\log_2(8)")).toBe("log(8, 2)")
    expect((evaluateExpression(latexToMathPad("\\log_2(8)")) as any).value).toBeCloseTo(3, 12)
    expect(latexToMathPad("\\log_{10}(1000)")).toBe("log(1000, 10)")
    expect((evaluateExpression(latexToMathPad("\\log_{10}(1000)")) as any).value).toBeCloseTo(3, 12)
  })
  it("keeps parsing after the differential in larger expressions", () => {
    expect(latexToMathPad("\\int_0^1 x^2\\,dx + 5")).toBe("integrate(x^2, x, 0, 1) + 5")
    expect((evaluateExpression(latexToMathPad("\\int_0^1 x^2\\,dx + 5")) as any).value).toBeCloseTo(5 + 1 / 3, 9)
    expect(latexToMathPad("2\\int_0^1 x\\,dx = 1")).toBe("2 * integrate(x, x, 0, 1) = 1")
  })
  it("converts higher-order derivatives", () => {
    expect(latexToMathPad("\\frac{d^2}{dx^2}(x^4)")).toBe("deriv(deriv(x^4, x), x)")
    expect((evaluateExpression(latexToMathPad("\\frac{d^2}{dx^2}(x^4)")) as any).value).toBe("12x^2")
    const third = latexToMathPad("\\frac{d^3}{dx^3} \\sin(x)")
    expect((evaluateExpression(third) as any).value).toBe("-cos(x)")
  })
  it("converts braced directional limits and round-trips them", () => {
    expect(latexToMathPad("\\lim_{x \\to 0^{+}} \\frac{1}{x}")).toBe('limit(1 / x, x, 0, "+")')
    expect(latexToMathPad("\\lim_{x \\to 0^{-}} \\frac{1}{x}")).toBe('limit(1 / x, x, 0, "-")')
    const round = latexToMathPad(toLatex('limit(1/x, x, 0, "+")'))
    expect(round).toBe('limit(1 / x, x, 0, "+")')
    expect((evaluateExpression(round) as any).value).toBe("∞")
  })
  it("converts inverse trig powers to inverse functions", () => {
    expect(latexToMathPad("\\sin^{-1}(0.5)")).toBe("asin(0.5)")
    expect((evaluateExpression(latexToMathPad("\\sin^{-1}(0.5)")) as any).value).toBeCloseTo(Math.PI / 6, 9)
  })
  it("converts double-pipe norms", () => {
    expect(latexToMathPad("\\|[3, 4]\\|")).toBe("norm([3, 4])")
    expect((evaluateExpression(latexToMathPad("\\|[3, 4]\\|")) as any).value).toBe(5)
    expect(latexToMathPad("\\left\\| v \\right\\|")).toBe("norm(v)")
  })
})

describe("second-audit importer fixes", () => {
  it("splits merged digits in \\frac12 even with trailing expressions", () => {
    expect(latexToMathPad("\\frac12 + 3")).toBe("1 / 2 + 3")
    expect(latexToMathPad("\\frac12 + \\frac34")).toBe("1 / 2 + 3 / 4")
    expect((evaluateExpression(latexToMathPad("\\frac12 + 3")) as any).value).toBe(3.5)
  })
  it("keeps parsing after \\pm", () => {
    expect(latexToMathPad("a \\pm b + c")).toBe("a ± b + c")
    expect(latexToMathPad("a \\mp b + c")).toBe("a ∓ b + c")
  })
  it("parses juxtaposed double-pipe norms", () => {
    expect(latexToMathPad("2\\|v\\|")).toBe("2 * norm(v)")
    expect(latexToMathPad("\\|v\\|")).toBe("norm(v)")
    expect(latexToMathPad("2|v|")).toBe("2 * abs(v)")
    expect(latexToMathPad("|v|")).toBe("abs(v)")
  })
  it("parses \\left[ ... \\right] as comma-separated arrays", () => {
    expect(latexToMathPad("\\left[1, 2, 3\\right]")).toBe("[1, 2, 3]")
    expect((evaluateExpression(latexToMathPad("\\left[1, 2, 3\\right]")) as any).value).toEqual([1, 2, 3])
  })
  it("strips \\text{if } and \\mathrm{if } prefixes in cases conditions", () => {
    const out = latexToMathPad("\\begin{cases} x^2 & \\text{if } x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}")
    expect(out).toContain("x > 0")
    expect(out).not.toContain("ifx")
    expect(out.startsWith("piecewise(")).toBe(true)
    const out2 = latexToMathPad("\\begin{cases} x^2 & \\mathrm{if}\\ x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}")
    expect(out2.startsWith("piecewise(")).toBe(true)
  })
  it("recognizes \\mathrm{d}x as the integral differential", () => {
    expect(latexToMathPad("\\int_0^1 x^2\\,\\mathrm{d}x")).toBe("integrate(x^2, x, 0, 1)")
    expect((evaluateExpression(latexToMathPad("\\int_0^1 x^2\\,\\mathrm{d}x")) as any).value).toBeCloseTo(1 / 3, 9)
  })
  it("normalizes CRLF line endings in documents and pastes", () => {
    const doc = texDocumentToNotebook(
      "\\documentclass{article}\r\n\\begin{document}\r\n\\begin{equation}\r\nx^2 + 1\r\n\\end{equation}\r\n\\end{document}",
    )
    expect(doc.text).toContain("x^2 + 1")
    expect(doc.text).not.toContain("\r")
    const pasted = convertPastedLatex("\\frac{a}{b}\r\n\\sqrt{x}")
    expect(pasted).toContain("a / b")
    expect(pasted).toContain("sqrt(x)")
    expect(pasted).not.toContain("\r")
  })
})
