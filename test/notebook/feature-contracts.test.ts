import { afterEach, describe, expect, it, vi } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { textWithAnswers } from "../../lib/notebook/export"
import { interpolate } from "../../lib/notebook/diagrams"

afterEach(() => vi.unstubAllGlobals())
describe("supported expression results", () => {
  it.each(["[exp(1000)]", "[[exp(1000)]]", "{answer: exp(1000)}", "[sqrt(-1), exp(1000)]"])(
    "reports nested overflow: %s",
    (expression) => {
      expect(evaluateExpression(expression).type).toBe("error")
    },
  )
  it.each(["constructor", "toString", "{}.constructor", '{}["constructor"]', "{}.toString()", "normal().constructor"])(
    "does not expose inherited JavaScript members: %s",
    (expression) => {
      expect(evaluateExpression(expression).type).toBe("error")
    },
  )
  it.each(['fetch("https://example.org/data")', 'read_csv("https://example.org/data.csv")'])(
    "does not run network requests in notebooks: %s",
    (expression) => {
      const fetch = vi.fn()
      vi.stubGlobal("fetch", fetch)
      const result = evaluateExpression(expression)
      expect(result.type).toBe("error")
      expect(result.value).toMatch(/network|remote/i)
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it("still reads CSV text and calls supported object helpers", () => {
    expect(evaluateExpression('read_csv("a,b\\n1,2").head(1)').type).toBe("dataframe")
    expect(evaluateExpression("normal(0, 1).cdf(0)").value).toBeCloseTo(0.5)
  })
})

describe("answers in exported notebooks", () => {
  it("replaces previous answers so exporting twice is stable", () => {
    const lines = [{ line: 0, kind: "math" as const, result: { type: "number" as const, value: 42 } }]
    const once = textWithAnswers("6 * 7 => 12", lines)
    expect(once).toBe("6 * 7 => 42")
    expect(textWithAnswers(once, lines)).toBe(once)
  })
  it("does not append math results to a note", () => {
    expect(textWithAnswers("// See A => B", [{ line: 0, kind: "note", result: { type: "number", value: 42 } }])).toBe(
      "// See A => B",
    )
  })
})

describe("diagram interpolation", () => {
  it("explains non-finite and missing values instead of silently drawing ?", () => {
    const result = interpolate("A[${x}] B[${y}]", (expr) => ({ value: expr === "x" ? Infinity : undefined }))
    expect(result.problems).toHaveLength(2)
    expect(result.source).toBe("A[?] B[?]")
  })
})

it("keeps caller prototypes out of variable and function lookup", () => {
  const variables = Object.create({ secret: 42 })
  expect(evaluateExpression("secret", variables).type).toBe("error")
  expect(evaluateExpression("constructor()", {}, false, {}).type).toBe("error")
})
it.each(['{__custom_type: "quantity", val: "bad", unit: "m"}', '{__custom_type: "complex", re: "bad", im: 1}'])(
  "rejects malformed tagged values: %s",
  (expression) => {
    expect(evaluateExpression(expression).type).toBe("error")
  },
)

it("does not let a notebook change vocabulary shared with other notebooks", () => {
  expect(evaluateExpression('const("private_constant", 42)').type).toBe("error")
  expect(evaluateExpression("private_constant").type).toBe("error")
  expect(evaluateExpression('unit("private_unit", 2, "length")').type).toBe("error")
  expect(evaluateExpression("1 private_unit").type).toBe("error")
})
