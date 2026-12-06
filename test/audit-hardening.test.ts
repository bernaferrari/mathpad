import { describe, expect, it } from "vitest"
import { evaluateExpression, formatResult } from "@/lib/math/evaluator"
import { MathEngine } from "@/lib/math-engine"
import { sanitizeSvg } from "@/lib/notebook/diagram-renderer"
import { interpolate } from "@/lib/notebook/diagrams"
import { explainLine } from "@/lib/notebook/explain"
import { parseImageLine } from "@/lib/notebook/lines"
import { scrubbedNumber } from "@/lib/notebook/scrub"

function evalNotebookLine(source: string) {
  const lines = source.split("\n")
  const doc = {
    textContent: source,
    descendants(cb: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      let pos = 0
      for (const textContent of lines) {
        cb({ type: { name: "paragraph" }, textContent }, pos)
        pos += textContent.length + 2
      }
    },
  }
  const { doc: processed } = new MathEngine().process(doc)
  return processed.results.get(processed.results.size ? Math.max(...processed.results.keys()) : 0)
}

function evalText(source: string) {
  const res = evalNotebookLine(source)
  if (!res || res.type === "error") throw new Error(String(res?.value ?? "No result"))
  return formatResult(res)
}

describe("CAS & Math Engine hardening", () => {
  it("handles postfix/convert/etc in dependsOn and print without JSON leaks", () => {
    const s = evalNotebookLine("solve(x + 3! = 10, x) =>")
    expect(s?.type).not.toBe("error")
    expect(String(s?.value)).not.toContain("{")
    expect(formatResult(s)).toContain("4")

    const pct = evalNotebookLine("solve(x + 10% = 5, x) =>")
    expect(pct?.type).not.toBe("error")
    expect(String(pct?.value)).not.toContain("{")

    const integ = evalNotebookLine("integrate(x!, x) =>")
    expect(integ?.type === "error" || !String(integ?.value).includes('"type"')).toBe(true)
  })

  it("eliminates IEEE-754 float noise in symbolic simplify and prevents Infinityx", () => {
    expect(evalText("simplify(0.1*x + 0.2*x - 0.3*x) =>")).toBe("0")
    expect(evalText("simplify(x * 1e200 * 1e200) =>")).not.toContain("Infinity")
    expect(evalText("integrate(1/(x^2 + 2), x) =>")).toContain("sqrt(2)")
  })

  it("guards symbolicSolve against extraneous/impossible roots and duplicates", () => {
    expect(evalNotebookLine("solve(x^0.5 = -3, x) =>")?.type).toBe("error")
    expect(evalNotebookLine("solve(abs(x + a) = -5, x) =>")?.type).toBe("error")
    expect(evalNotebookLine("solve(exp(x + a) = 0, x) =>")?.type).toBe("error")
    expect(evalNotebookLine("solve(a / x = 0, x) =>")?.type).toBe("error")
    expect(evalText("solve((x - a)^2 = 0, x) =>")).toBe("a")
  })

  it("rejects out-of-domain one-sided L'Hôpital limits and handles zero limits", () => {
    expect(evalNotebookLine('limit(sqrt(x)^3 / x, x, 0, "-") =>')?.type).toBe("error")
    expect(evalText('limit(sqrt(x)^3 / x, x, 0, "+") =>')).toBe("0")
  })

  it("computes numerical deriv of constant expressions as 0", () => {
    expect(evalText("deriv(pi, 1) =>")).toBe("0")
    expect(evalText("a = 5\nderiv(a, 1) =>")).toBe("0")
    expect(evalText("deriv(sin(x)^2 + cos(x)^2, 1) =>")).toBe("0")
  })

  it("caps symbolic expand complexity against OOM DoS", () => {
    expect(evalNotebookLine("expand((a + b + c + d)^12) =>")?.type).toBe("error")
  })

  it("preserves full precision in unit conversions and supports Kelvin & Ohm", () => {
    const rad = evalNotebookLine("180 deg in rad =>")
    expect(Number(rad?.value)).toBeCloseTo(Math.PI, 14)
    expect(evalText("2 kg * 5 K =>")).toContain("10")
    expect(evalText("10 V / 2 A in Ω =>")).toContain("5")
  })

  it("enforces transitive unit equality", () => {
    expect(evalText("5 km == 5 =>")).toBe("0")
    expect(evalText("5 m == 5 =>")).toBe("0")
    expect(evalText("5 km == 5000 m =>")).toBe("1")
  })

  it("fixes linreg().predict calling convention, pipe simplify, and matrix spectral 2-norm", () => {
    expect(evalText("r = linreg([1, 2, 3], [2, 4, 6])\nr.predict(5) =>")).toBe("10")
    expect(evalNotebookLine("r = linreg([1, 2, 3], [2, 4, 6])\nr.predict() =>")?.type).toBe("error")
    expect(evalText('"x^2 + 2x^2" | simplify =>')).toBe("3x^2")
    expect(evalText("norm(eye(4), 2) =>")).toBe("1")
  })

  it("solves self-referential equations and formats false properly", () => {
    expect(evaluateExpression("x = 2*x - 5").value).toBe(5)
    expect(formatResult({ value: false, type: "boolean" })).toBe("false")
  })

  it("recovers cancellation for trig(|x| > 1) and finds tangent roots", () => {
    expect(evalText("sin(2) + 1e-20 - sin(2) =>")).toContain("1e-20")
    const roots = evalText("solve((x - 1.234)^2 * (x - 5) = 0) =>")
    expect(roots).toContain("1.234")
    expect(roots).toContain("5")
    expect(evalText("solve(x(2 + 3) = 10) =>")).toBe("2")
  })
})

describe("Security, Editor & Notebook hardening", () => {
  it("sanitizes dangerous SVG markup", () => {
    const dirty =
      '<svg><script>alert(1)</script><a href="javascript:alert(1)" onclick="x()">hi</a><foreignObject>bad</foreignObject><rect width="10" height="10"/></svg>'
    const clean = sanitizeSvg(dirty)
    expect(clean).not.toContain("<script")
    expect(clean).not.toContain("javascript:")
    expect(clean).not.toContain("onclick")
    expect(clean).not.toContain("foreignObject")
    expect(clean).toContain("<rect")
  })

  it("escapes Mermaid injection chars in diagram labels", () => {
    const out = interpolate("graph TD\nA[${x}]", () => ({ value: "a; b [c] %% {d}" }))
    expect(out.source).not.toContain(";")
    expect(out.source).not.toContain("%%")
    expect(out.source).not.toContain("{d}")
  })

  it("rejects cleartext http:// remote images", () => {
    expect(parseImageLine("![](http://example.com/a.png)")).toBeNull()
    expect(parseImageLine("![](https://example.com/a.png)")).not.toBeNull()
  })

  it("substitutes Greek variables in Show Your Work", () => {
    const work = explainLine("θ + 1 =>", { theta: 2 }, {}, { value: 3, type: "number" })
    expect(work?.steps.some((s) => s.includes("2"))).toBe(true)
  })

  it("scrubs negative numbers in the natural direction", () => {
    const mods = { altKey: false, shiftKey: false }
    expect(scrubbedNumber("-5", 6, mods, ".")).toBe("-4")
    expect(scrubbedNumber("-5", -6, mods, ".")).toBe("-6")
    expect(scrubbedNumber("5", 6, mods, ".")).toBe("6")
  })
})
