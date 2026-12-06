import { describe, expect, it } from "vitest"
import { evaluateExpression, formatResult } from "@/lib/math/evaluator"
import { MathEngine } from "@/lib/math-engine"
import { sanitizeSvg } from "@/lib/notebook/diagram-renderer"
import { interpolate } from "@/lib/notebook/diagrams"
import { explainLine } from "@/lib/notebook/explain"
import { convertPastedLatex, texDocumentToNotebook } from "@/lib/notebook/latex-import"
import { isIncompleteAtCaret, parseImageLine, sanitizePendingEditLine } from "@/lib/notebook/lines"
import { scrubbedNumber } from "@/lib/notebook/scrub"
import { findLengthEdit } from "@/components/landing/pendulum"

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

  it("computes accurate spectral 2-norm for dense matrices with n >= 8", () => {
    const res = evaluateExpression("norm(ones(12, 12), 2)")
    expect(res.type).toBe("number")
    expect(Number(res.value)).toBeCloseTo(12, 9)
  })

  it("preserves valid solutions in multi-branch symbolicSolve when a sibling branch is impossible", () => {
    const r1 = evaluateExpression("solve((sqrt(x + a) - 1)^2 = 4, x)")
    expect(r1.type).not.toBe("error")
    expect(String(r1.value)).toContain("9")
    expect(String(r1.value)).toContain("a")

    const r2 = evaluateExpression("solve(abs(exp(x + a) - 1) = 2, x)")
    expect(r2.type).not.toBe("error")
    expect(String(r2.value)).toContain("ln(3)")
    expect(String(r2.value)).toContain("a")
  })

  it("avoids overflow/underflow and float noise in simplify()", () => {
    const huge = evaluateExpression("simplify(1e-200*x + 1e150*x)")
    expect(String(huge.value)).not.toContain("Infinity")
    const tiny = evaluateExpression("simplify(1e-310*x + 1e-310*x)")
    expect(String(tiny.value)).not.toBe("0")
    expect(String(evaluateExpression("simplify(0.1 * 3 * x - 0.3 * x)").value)).toBe("0")
    expect(String(evaluateExpression("simplify(0.1 + 0.2 - 0.3)").value)).toBe("0")
  })

  it("keeps Ω/Omega as solvable variables while formatting ohm conversions as Ω", () => {
    expect(evaluateExpression("solve(2*Omega + 1 = 9)").value).toBe(4)
    expect(evalText("solve(Ω + 1 = 5) =>")).toBe("4")
    expect(evalText("10 V / 2 A in Ω =>")).toBe("5 Ω")
  })

  it("does not hide tiny discontinuous jump limits as 0", () => {
    expect(evaluateExpression("limit(1e-13 * abs(x) / x, x, 0)").type).toBe("error")
  })

  it("handles constant derivatives across named callables, floor, and trig identities", () => {
    expect(evalText("a = 5\nf(x) = a\nderiv(f, 1) =>")).toBe("0")
    expect(evaluateExpression("deriv(floor(x), 1.5)").value).toBe(0)
    expect(evaluateExpression("deriv(sin(2*x) - 2*sin(x)*cos(x), 1)").value).toBe(0)
  })

  it("rejects ordered comparisons between quantities and plain numbers, and allows Kelvin powers/reciprocals", () => {
    expect(evaluateExpression("5 km <= 5").type).toBe("error")
    expect(evaluateExpression("5 km >= 5").type).toBe("error")
    const invK = evaluateExpression("1 / 5 K")
    expect(invK.type).toBe("quantity")
    const sqK = evaluateExpression("(5 K)^2")
    expect(sqK.type).toBe("quantity")
  })

  it("solves self-referential equations in notebooks", () => {
    expect(evalText("x = 2*x - 5 =>")).toBe("5")
  })

  it("finds irrational and repeating-decimal tangent roots", () => {
    const r1 = evaluateExpression("solve((x - 1/3)^2 * (x - 5) = 0, x)")
    expect(Array.isArray(r1.value)).toBe(true)
    const vals1 = r1.value as number[]
    expect(vals1.some((v) => Math.abs(v - 1 / 3) < 1e-6)).toBe(true)
    expect(vals1.some((v) => Math.abs(v - 5) < 1e-6)).toBe(true)

    const r2 = evaluateExpression("solve((x - sqrt(2))^2 * (x - 5) = 0, x)")
    expect(Array.isArray(r2.value)).toBe(true)
    const vals2 = r2.value as number[]
    expect(vals2.some((v) => Math.abs(v - Math.SQRT2) < 1e-6)).toBe(true)
    expect(vals2.some((v) => Math.abs(v - 5) < 1e-6)).toBe(true)
  })

  it("hardens SVG sanitizer against SMIL, style, entity-obfuscated hrefs, and malformed XML", () => {
    expect(
      sanitizeSvg(
        `<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="href" to="javascript:alert(1)"/><style>body{background:url(https://evil)}</style><text>ok</text></svg>`,
      ),
    ).not.toMatch(/<set|<style|javascript:|evil/i)
    expect(
      sanitizeSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink"><a x:href="java&#x09;script:alert(1)"><text>x</text></a></svg>`,
      ),
    ).not.toMatch(/href/i)
    expect(sanitizeSvg(`<svg/onload=alert(1)>`)).not.toMatch(/onload/i)
  })

  it("does not drop digits after π in explainLine", () => {
    const work = explainLine("π2 + 1", {}, {}, evaluateExpression("pi * 2 + 1"))
    expect(work?.steps.join(" ")).toContain("2")
  })

  it("preserves LaTeX inside $...$ and handles \\\\% comments without corrupting math", () => {
    const converted = convertPastedLatex("Here is $\\textbf{x} + 1$ and \\textbf{bold}")
    expect(converted).toContain("**bold**")
    expect(converted).not.toContain("$**x**")
    const doc = texDocumentToNotebook("x = 1\\\\% trailing comment\ny = 2")
    expect(doc.text).not.toContain("trailing comment")
    const mixed = convertPastedLatex("First \\(a + b\\) then $c + d$")
    expect(mixed).toContain("$a + b$")
    expect(mixed).toContain("$c + d$")
  })

  it("blocks CDATA mXSS, CSS hex escapes, unknown tags, and external url() in sanitizeSvg", () => {
    const cdata = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><desc><![CDATA[><img src=x onerror=alert(1)>]]></desc></svg>`,
    )
    expect(cdata).not.toContain("<![CDATA[")
    expect(cdata).not.toMatch(/<img|onerror/i)

    const cssEscape = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:\\75 rl(https://evil)" fill="url(https://evil)" stroke="url(#localGrad)"/></svg>`,
    )
    expect(cssEscape).not.toContain("evil")
    expect(cssEscape).toContain("url(#localGrad)")

    const extraTags = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg"><img src="https://evil"/><animateColor/><discard/><rect width="5" height="5"/></svg>`,
    )
    expect(extraTags).not.toMatch(/<img|<animateColor|<discard/i)
    expect(extraTags).toContain("<rect")

    expect(
      sanitizeSvg(
        `<!DOCTYPE svg [<!ENTITY xxe "boom">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>`,
      ),
    ).toBe("")
  })

  it("rejects tiny jump discontinuities in deriv while allowing large constant offsets and named cancellation identities", () => {
    expect(evaluateExpression("deriv(1e-17 * floor(x), 0)").type).toBe("error")
    expect(evaluateExpression("deriv(1e-17 * if(x >= 0, 1, 0), 0)").type).toBe("error")
    expect(evalText("a = 1e7\nf(x) = a\nderiv(f, 1) =>")).toBe("0")
    expect(evaluateExpression("deriv(floor(1e7 + x), 1.5)").value).toBe(0)
    expect(evalText("f(x) = sin(2*x) - 2*sin(x)*cos(x)\nderiv(f, 1) =>")).toBe("0")
  })

  it("does not crash valid limit/deriv/solve expressions on exact rational overflow in polynomial.ts", () => {
    expect(evaluateExpression("limit((x + 1e300)^8 / x^8, x, infinity)").value).toBe(1)
    expect(String(evaluateExpression("deriv(1e300^7 * 0 + x, 1)").value)).not.toMatch(/Exact calculation is too large/i)
    expect(evaluateExpression("deriv(1e100^2 * 0 + x, 1)").value).toBe(1)
    expect(String(evaluateExpression("solve(1e300^7 * 0 + x = 5, x)").value)).not.toMatch(
      /Exact calculation is too large/i,
    )
    expect(evaluateExpression("solve(1e100^2 * 0 + x = 5, x)").value).toBe(5)
  })

  it("finds tangent roots for irrational and trig equations while rejecting nonzero minima", () => {
    const poly = evaluateExpression("solve((x^2 - 2)^2 * (x - 5) = 0, x)")
    expect(Array.isArray(poly.value)).toBe(true)
    const pVals = poly.value as number[]
    expect(pVals.some((v) => Math.abs(v - Math.SQRT2) < 1e-6)).toBe(true)
    expect(pVals.some((v) => Math.abs(v + Math.SQRT2) < 1e-6)).toBe(true)
    expect(pVals.some((v) => Math.abs(v - 5) < 1e-6)).toBe(true)

    const nonPeriodic = evaluateExpression("solve((atan(x) - 0.5)^2 * (x - 5) = 0, x)")
    expect(Array.isArray(nonPeriodic.value)).toBe(true)
    const npVals = nonPeriodic.value as number[]
    expect(npVals.some((v) => Math.abs(v - Math.tan(0.5)) < 1e-6)).toBe(true)
    expect(npVals.some((v) => Math.abs(v - 5) < 1e-6)).toBe(true)

    // Periodic tangent roots: does not silently return only 5; with a guess finds pi/6.
    const periodic = evaluateExpression("solve((sin(x) - 0.5)^2 * (x - 5) = 0, x)")
    expect(periodic.type).toBe("error")
    expect(String(periodic.value)).toMatch(/too many solutions/i)
    const guided = evaluateExpression('solve("(sin(x) - 0.5)^2 * (x - 5) = 0", "x", 0.5)')
    expect(Number(guided.value)).toBeCloseTo(Math.PI / 6, 6)

    expect(evaluateExpression("solve((x - 1)^4 + 1e-20 = 0, x)").type).toBe("error")
    expect(evaluateExpression("solve(x^4 + 1e-30 = 0, x)").type).toBe("error")
  })

  it("caps exponential branch explosion in symbolicSolve and rejects 1e-15 jump limits", () => {
    let nested = "x + a"
    for (let i = 0; i < 8; i++) nested = `abs(${nested}) - b`
    const capped = evaluateExpression(`solve(${nested} = c, x)`)
    expect(capped.type).toBe("error")
    expect(String(capped.value)).toMatch(/too many symbolic branches/i)
    expect(evaluateExpression("limit(1e-15 * abs(x) / x, x, 0)").type).toBe("error")
  })

  it("handles compound Ω unit targets, Greek function expansion in explainLine, and postfix self-ref equations", () => {
    expect(evalText("(2 + 3) Ω =>")).toContain("5 Ω")
    expect(evalText("1 / (5 Ω) in 1/Ω =>")).toContain("0.2")
    const work = explainLine(
      "φ(5) =>",
      {},
      { phi: { name: "phi", params: ["x"], body: "x^2 + 1" } },
      { value: 26, type: "number" },
    )
    expect(work?.steps.some((s) => s.includes("5^2 + 1") || s.includes("5² + 1"))).toBe(true)
    expect(evalText("x = x + 10% - 0.1*x + 5 - x =>")).toBe("5")
  })

  it("sanitizes only actively edited trailing-operator lines without breaking complete syntax", () => {
    expect(sanitizePendingEditLine("L =", 2, ["L = 1 m", "", "L ="])).toBe("")
    expect(sanitizePendingEditLine("L = ", 2, ["L = 1 m", "", "L = "])).toBe("")
    expect(sanitizePendingEditLine("θ =", 0, ["θ ="])).toBe("")
    expect(sanitizePendingEditLine("x +=", 1, ["x = 1", "x +="])).toBe("")
    expect(sanitizePendingEditLine("L = 1 m =", 0, ["L = 1 m ="])).toBe("L = 1 m ")
    expect(
      sanitizePendingEditLine("T = 2*pi*sqrt(L/g) =", 2, ["L = 1 m", "g = 9.81 m/s^2", "T = 2*pi*sqrt(L/g) ="]),
    ).toBe("T = 2*pi*sqrt(L/g) ")
    expect(sanitizePendingEditLine("f(5) =", 1, ["f(x) = x^2", "f(5) ="])).toBe("f(5) ")
    expect(sanitizePendingEditLine("f(x) =", 0, ["f(x) ="])).toBe("f(x) ")
    // Complete multi-line function with matching end stays intact.
    expect(sanitizePendingEditLine("f(x) =", 0, ["f(x) =", "x * 2", "end"])).toBe("f(x) =")
    // Complete arrows, comparisons, and trailing '=' inside comments stay untouched.
    expect(sanitizePendingEditLine("L =>", 0, ["L =>"])).toBe("L =>")
    expect(sanitizePendingEditLine("L ==", 0, ["L =="])).toBe("L ==")
    expect(sanitizePendingEditLine("x = 5 // note =", 0, ["x = 5 // note ="])).toBe("x = 5 // note =")

    // Mid-typing missing operand right at the caret (`sqrt(L*48 +| / g) =>`, `1 +| =>`, `sqrt(|)`).
    const expr = "T = 2 * pi * sqrt(L*48 + / g) =>"
    const afterPlus = expr.indexOf("+") + 1
    expect(isIncompleteAtCaret(expr, afterPlus)).toBe(true)
    expect(isIncompleteAtCaret(expr, afterPlus + 1)).toBe(true)
    expect(isIncompleteAtCaret(expr, expr.length)).toBe(false)
    expect(sanitizePendingEditLine(expr, 0, [expr], afterPlus)).toBe("")
    expect(sanitizePendingEditLine(expr, 0, [expr], expr.length)).toBe(expr)
    expect(isIncompleteAtCaret("1 + =>", 3)).toBe(true)
    expect(isIncompleteAtCaret("1 * -2 =>", 3)).toBe(false)
    expect(isIncompleteAtCaret("sqrt()", 5)).toBe(true)
    expect(isIncompleteAtCaret('s = "1 +"', 8)).toBe(false)
  })

  it("formats interactive pendulum length edits while preserving unit and decimal style", () => {
    const src = "L = 1 m\ng = 9.81 m/s^2\nT = 2*pi*sqrt(L/g) =>"
    expect(findLengthEdit(src, 4, ".")).toEqual({ lineIndex: 0, from: 4, to: 5, next: "4" })
    expect(findLengthEdit(src, 2.4, ",")).toEqual({ lineIndex: 0, from: 4, to: 5, next: "2,4" })
    expect(findLengthEdit("L = 100 cm\nT =>", 2.5, ".")).toEqual({ lineIndex: 0, from: 4, to: 7, next: "250" })
    expect(findLengthEdit("L = 1,5 m\nT =>", 0.5, ".")).toEqual({ lineIndex: 0, from: 4, to: 7, next: "0,5" })
    expect(findLengthEdit("g = 9.81 m/s^2", 2, ".")).toBeNull()
  })
})
