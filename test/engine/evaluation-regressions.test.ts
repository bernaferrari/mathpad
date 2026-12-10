import { describe, expect, it, vi } from "vitest"
import { evaluateExpression, parseDocument } from "../../lib/calculator"
import { MathEngine } from "../../lib/math-engine"
import { parseImageLine } from "../../lib/notebook/lines"
import { formatNumber, formatValue } from "../../lib/notebook/format"
import { toLatex } from "../../lib/notebook/latex"
import { explainSolve } from "../../lib/notebook/solve-steps"

const value = (source: string, vars = {}) => evaluateExpression(source, vars).value
const notebook = (source: string) =>
  new MathEngine().process({
    textContent: source,
    descendants(visit) {
      let pos = 0
      for (const text of source.split("\n")) {
        visit({ type: { name: "paragraph" }, textContent: text }, pos)
        pos += text.length + 2
      }
    },
  })

describe("review correctness regressions", () => {
  it("does not replace built-in functions with equations", () => {
    const { doc } = notebook("sin(x) = 0.5 =>\nsin(pi) =>")
    expect(doc.functions.sin).toBeUndefined()
    expect([...doc.results.values()].at(-1)?.value).toBe(0)
  })
  it("executes function redefinitions from top to bottom", () => {
    const { doc } = notebook("f(x) = x^2\nf(3) =>\nf(x) = x + 1\nf(3) =>")
    expect([...doc.results.values()].map((r) => r.value)).toEqual([9, 4])
  })
  it("solves for a previously assigned x", () => expect(value('solve("x^2 - 5x + 6 = 0")', { x: 3 })).toEqual([2, 3]))
  it("rejects adjacent expressions in a multiline body", () => {
    expect(evaluateExpression("f(3)", {}, false, parseDocument("f(x) =\nx\nx + 1\nend").functions).type).toBe("error")
  })
  it("finds even multiplicity roots", () => expect(value("(x-0.123)^4 = 0")).toBeCloseTo(0.123, 10))
  it("finds large logarithmic roots", () => expect(Number(value("ln(x) = 100")) / Math.exp(100)).toBeCloseTo(1, 10))
  it("rejects singular matrices after roundoff", () =>
    expect(evaluateExpression("inv([[1,2,3],[4,5,6],[7,8,9]])").type).toBe("error"))
  it("uses matrix multiplication for matrix powers", () =>
    expect(value("[[1,2],[3,4]]^2")).toEqual([
      [7, 10],
      [15, 22],
    ]))
  it("does not guess a unit for an undefined variable", () => expect(evaluateExpression("m * 9.81").type).toBe("error"))
  it("preserves large safe integers", () => expect(formatNumber(2 ** 40)).toBe("1,099,511,627,776"))
  it("compares every adjacent pair in a chain", () => expect(value("3 > 2 > 1")).toBe(1))
  it("does not ignore extra function arguments", () => expect(evaluateExpression("sqrt(1,000)").type).toBe("error"))
  it("adds two percentages", () => expect(value("10% + 10%")).toBeCloseTo(0.2))
  it("supports paper style function arguments", () => expect(value("sin 2x", { x: 0.5 })).toBeCloseTo(Math.sin(1)))
  it("escapes percentages for LaTeX", () => expect(toLatex("10%")).toBe("10\\%"))
  it("shows two decimal places for currency", () =>
    expect(formatValue({ __custom_type: "quantity", val: 43.5, unit: "usd" })).toBe("43.50 USD"))
  it("does not fabricate polynomial work for a trigonometric equation", () =>
    expect(explainSolve("sin(2*pi*x) + x = 1")).toBeNull())
  it("keeps specific empty-list errors", () =>
    expect([...notebook("x = first([])").doc.errors.values()][0]).toMatch(/first.*empty/))
})

it.each(["![a](https://[)", "![a](https://)", "![a](javascript:alert)"])("rejects malformed image URLs: %s", (source) =>
  expect(parseImageLine(source)).toBeNull(),
)

it("rejects enormous matrices before allocating memory", () => {
  for (const source of ["zeros(1e5,1e5)", "ones(1e9)", "eye(1e6)", "zeros(-1)", "zeros(1.5)"])
    expect(evaluateExpression(source).type, source).toBe("error")
})
it("shares a finite budget across recursive calls", () => {
  const result = evaluateExpression("f(100)", {}, false, {
    f: { name: "f", params: ["x"], body: "if(x < 1, 1, f(x-1) + f(x-1))" },
  })
  expect(result.type).toBe("error")
  expect(result.value).toMatch(/limit/)
})
it("verifies oscillatory derivatives at more than one scale", () => {
  expect(Number(evaluateExpression("deriv(sin(2000*pi*x), 0)").value) / (2000 * Math.PI)).toBeCloseTo(1, 6)
  expect(evaluateExpression("deriv(abs(x), 0)").type).toBe("error")
})
it("does not let a multiline header override a built-in", () => {
  expect(parseDocument("sin(x) =\n0.5\nend").functions.sin).toBeUndefined()
})

it("stores notebook scopes linearly and bounds retained history", () => {
  // Isolate retained history accounting from the separately tested wall-clock budget.
  const clock = vi.spyOn(Date, "now").mockReturnValue(0)
  try {
    const source = Array.from({ length: 900 }, (_, i) => `v${i} = ${i}`).join("\n") + "\n2+2 =>"
    const first = notebook(source)
    expect(first.cache.limited).toBe(false)
    expect(first.cache.scopes.lines).toHaveLength(901)
    expect(first.cache.scopes.lines.filter((line) => line.variable)).toHaveLength(900)
    expect(JSON.stringify(first.cache.scopes).length).toBeLessThan(50_000)
    expect([...first.doc.results.values()].at(-1)?.value).toBe(4)
    const tooLong = notebook([...Array(10001).fill("// note"), "2+2 =>"].join("\n"))
    expect(tooLong.cache.limited).toBe(true)
    expect(tooLong.cache.scopes.lines).toHaveLength(10001)
    expect([...tooLong.doc.errors.values()].at(-1)).toMatch(/memory limit/)
    const doc = {
      textContent: source,
      descendants(visit: any) {
        let pos = 0
        source.split("\n").forEach((text) => {
          visit({ type: { name: "paragraph" }, textContent: text }, pos)
          pos += text.length + 2
        })
      },
    }
    expect(new MathEngine().process(doc, first.cache).doc).toEqual(first.doc)
  } finally {
    clock.mockRestore()
  }
})

it("does not coerce false list comparisons into true", () => {
  for (const source of ["[1,2] < [0,1]", "[1,2] == [1,3]"]) {
    const result = evaluateExpression(source)
    expect(result.type === "error" || result.value === 0, JSON.stringify(result)).toBe(true)
  }
})
it("verifies integration accuracy instead of accepting aliased samples", () => {
  const result = evaluateExpression("integrate(cos(4000*pi*x),0,1)")
  expect(result.type === "error" || Math.abs(Number(result.value)) < 1e-7, JSON.stringify(result)).toBe(true)
})
it("uses syntax coefficients in linear solve explanations with large offsets", () => {
  const work = explainSolve("x + 10000000000000000 = 10000000000000004")!
  expect(work.steps.at(-1)).toBe("x = 4")
  expect(work.steps.join(" ")).not.toMatch(/undefined|÷ 0/)
})

it("rejects oversized string results before transferring them to the main thread", () => {
  expect(evaluateExpression("text + text", { text: "x".repeat(600_000) }).type).toBe("error")
})
it("bounds flattening of shared array trees", () => {
  let tree: unknown = [1]
  for (let i = 0; i < 18; i++) tree = [tree, tree]
  expect(evaluateExpression("sum(tree)", { tree }).type).toBe("error")
})

it("bounds parser input before creating a large AST", () => {
  for (const source of ["(".repeat(200) + "1" + ")".repeat(200), "1+".repeat(6000) + "1", "1".repeat(100001)])
    expect(evaluateExpression(source).type).toBe("error")
})

it("keeps large offsets distinct in displayed subtraction", () => {
  const work = explainSolve("x + 10000000000000000 = 10000000000000004")!
  expect(work.steps.join(" ")).toContain("10,000,000,000,000,004 − 10,000,000,000,000,000")
})
it("normalizes extreme quadratic coefficients before showing the discriminant", () => {
  const work = explainSolve("1e200*x^2 = 1e200")
  expect(work).not.toBeNull()
  expect(work!.steps.join(" ")).not.toMatch(/∞|undefined/)
  expect(work!.steps.at(-1)).toBe("x = −1 or x = 1")
})
