import { describe, expect, it } from "vitest"
import { typeset } from "../../lib/notebook/typeset"
import { toLatex, workToLatex } from "../../lib/notebook/latex"

describe("typeset", () => {
  it("raises exponents", () => {
    expect(typeset("vy^2 ÷ (2 × g)")).toEqual([{ text: "vy" }, { text: "2", sup: true }, { text: " ÷ (2 × g)" }])
    expect(typeset("14.1413^2")).toEqual([{ text: "14.1413" }, { text: "2", sup: true }])
  })

  it("handles negative and bracketed exponents", () => {
    expect(typeset("2^−1")).toEqual([{ text: "2" }, { text: "−1", sup: true }])
    expect(typeset("e^(n + 1)")).toEqual([{ text: "e" }, { text: "n + 1", sup: true }])
    expect(typeset("x^θ")).toEqual([{ text: "x" }, { text: "θ", sup: true }])
  })

  it("draws roots", () => {
    expect(typeset("sqrt(81)")).toEqual([{ text: "√(81)" }])
    expect(typeset("cbrt(27)")).toEqual([{ text: "∛(27)" }])
  })

  it("leaves a stray ^ alone", () => {
    expect(typeset("a ^ ")).toEqual([{ text: "a ^ " }])
  })
})

describe("latex", () => {
  it("translates operators, powers, roots and Greek", () => {
    expect(toLatex("vy^2 ÷ (2 × g)")).toBe("\\frac{\\mathrm{vy}^{2}}{2 \\times g}")
    expect(toLatex("sqrt(a^2 + b^2)")).toBe("\\sqrt{a^{2} + b^{2}}")
    expect(toLatex("2 × θ")).toBe("2 \\times \\theta")
    expect(toLatex("π × r^2")).toBe("\\pi \\times r^{2}")
    expect(toLatex("1,400")).toBe("1400")
    expect(toLatex("6.02 × 10²³")).toBe("6.02 \\times 10^{23}")
  })

  it("aligns a worked answer", () => {
    expect(workToLatex({ label: "total", steps: ["price × qty", "12.5 × 4", "50"] })).toBe(
      "\\begin{aligned}\n  \\mathrm{total} &= \\mathrm{price} \\times \\mathrm{qty} \\\\\n  &= 12.5 \\times 4 \\\\\n  &= 50\n\\end{aligned}",
    )
  })

  it("keeps 'or' as words between solutions", () => {
    expect(toLatex("x = 3 or x = 2")).toBe("x = 3 \\quad\\text{or}\\quad x = 2")
  })
})
