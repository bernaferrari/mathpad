import { beforeEach, describe, expect, it } from "vitest"
import { evaluateExpression, type CustomFunctionDefinition } from "../../lib/calculator"
import { explainLine, prettyMath } from "../../lib/notebook/explain"
import { formatNumber, formatValue, friendlyError } from "../../lib/notebook/format"
import { textWithAnswers } from "../../lib/notebook/export"
import { lineKind } from "../../lib/notebook/lines"
import { decodeNotebook, encodeNotebook, readSharedFromHash } from "../../lib/notebook/share"

describe("formatNumber", () => {
  it.each([
    [5600, "5,600"],
    [0.1 + 0.2, "0.3"],
    [Math.PI, "3.1416"],
    [-2.5, "−2.5"],
    [0, "0"],
    [-0, "0"],
    [1.5e20, "1.5 × 10²⁰"],
    [6.62607015e-34, "6.62607 × 10⁻³⁴"],
    [0.00012346, "0.0001235"],
    [Infinity, "∞"],
  ])("%s → %s", (n, shown) => {
    expect(formatNumber(n)).toBe(shown)
  })

  it("formats quantities, complex numbers and lists", () => {
    expect(formatValue({ val: 3.10686, unit: "miles", __custom_type: "quantity" })).toBe("3.1069 miles")
    expect(formatValue({ re: 0, im: 2, __custom_type: "complex" })).toBe("2i")
    expect(formatValue({ re: 1, im: -1, __custom_type: "complex" })).toBe("1 − i")
    expect(formatValue([1, 2, 3])).toBe("[1, 2, 3]")
    expect(formatValue(5, "F")).toBe("5 °F")
  })
})

describe("friendlyError", () => {
  it("explains undefined names with a fix", () => {
    const e = friendlyError("Undefined variable: speed")
    expect(e.title).toBe("“speed” isn’t defined yet")
    expect(e.hint).toContain("speed = 5")
  })

  it("splits engine advice into title and hint", () => {
    const e = friendlyError("Can't add km and kg — they measure different things")
    expect(e.title).toBe("Can't add km and kg")
    expect(e.hint).toBe("They measure different things")
  })

  it("keeps specific engine messages", () => {
    expect(friendlyError("Missing closing parenthesis )").title).toBe("Missing closing parenthesis )")
  })
})

describe("show your work", () => {
  const fns: Record<string, CustomFunctionDefinition> = {
    f: { name: "f", params: ["x"], body: "x^2 + 1" },
    area: { name: "area", params: ["w", "h"], body: "w * h" },
  }

  it("substitutes values into an assignment", () => {
    const scope = { price: 12.5, qty: 4 }
    const result = evaluateExpression("price * qty", scope)
    expect(explainLine("total = price * qty =>", scope, fns, result)).toEqual({
      label: "total",
      steps: ["price × qty", "12.5 × 4", "50"],
    })
  })

  it("expands a function call through its definition", () => {
    const result = evaluateExpression("f(5)", {}, false, fns)
    expect(explainLine("f(5) =>", {}, fns, result)?.steps).toEqual(["f(5)", "5^2 + 1", "25 + 1", "26"])
  })

  it("plugs variables into function arguments", () => {
    const scope = { a: 3, b: 4 }
    const result = evaluateExpression("area(a, b)", scope, false, fns)
    expect(explainLine("area(a, b) =>", scope, fns, result)?.steps).toEqual(["area(a, b)", "3 × 4", "12"])
  })

  it("wraps negative values in brackets", () => {
    const scope = { x: -3 }
    const result = evaluateExpression("x^2", scope)
    expect(explainLine("x^2 =>", scope, fns, result)?.steps).toEqual(["x^2", "(−3)^2", "9"])
  })

  it("has nothing to explain for errors", () => {
    const result = evaluateExpression("nope + 1", {})
    expect(explainLine("nope + 1 =>", {}, fns, result)).toBeNull()
  })

  it("typesets operators like on paper", () => {
    expect(prettyMath("a*b/c - -2")).toBe("a × b ÷ c − −2")
    expect(prettyMath("-x + 3")).toBe("−x + 3")
  })
})

describe("share links", () => {
  it("round-trips a notebook through the URL fragment", async () => {
    const nb = { decimal: "." as const, title: "Lab 3 · café ☕", text: "# Lab 3\nv = 12 m\nv * 2 =>" }
    const payload = await encodeNotebook(nb)
    expect(payload).toMatch(/^[01][A-Za-z0-9_-]+$/)
    expect(await decodeNotebook(payload)).toEqual(nb)
    expect(await readSharedFromHash(`#nb=${payload}`)).toEqual(nb)
  })

  it("ignores garbage", async () => {
    expect(await decodeNotebook("1!!!")).toBeNull()
    expect(await readSharedFromHash("#other=1")).toBeNull()
  })
})

describe("notebook lines", () => {
  it("classifies lines", () => {
    expect(lineKind("# Title")).toBe("heading")
    expect(lineKind("## Part")).toBe("subheading")
    expect(lineKind("// note")).toBe("note")
    expect(lineKind("  ")).toBe("blank")
    expect(lineKind("x = 2")).toBe("math")
    expect(lineKind("#hashtag")).toBe("math")
  })

  it("appends answers for homework export", () => {
    const text = "x = 2\nx * 3 =>\ny =>"
    const out = textWithAnswers(text, [
      { line: 0, kind: "math" },
      { line: 1, kind: "math", result: { type: "number", value: 6 } },
      { line: 2, kind: "math", error: "Undefined variable: y" },
    ])
    expect(out).toBe("x = 2\nx * 3 => 6\ny => (“y” isn’t defined yet)")
  })
})

describe("storage", () => {
  beforeEach(() => {
    const data = new Map<string, string>()
    ;(globalThis as any).window = globalThis
    ;(globalThis as any).localStorage = {
      get length() {
        return data.size
      },
      key: (index: number) => [...data.keys()][index] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    }
  })

  it("creates, renames from heading, and deletes", async () => {
    const s = await import("../../lib/notebook/storage")
    const nb = s.createNotebook({ title: "Untitled", text: "" })
    expect(s.titleFromText("# Chem lab\nx = 1")).toBe("Chem lab")
    // Quiet titles: a formula or a comment is content, never a name.
    expect(s.titleFromText("x = 1")).toBeNull()
    expect(s.titleFromText("\n// Lab 2 notes\nx = 1")).toBeNull()
    expect(s.titleFromText("   ")).toBeNull()
    // The first heading after math still names the notebook.
    expect(s.titleFromText("x = 1\n# Chem lab")).toBe("Chem lab")
    expect(s.notebookTitle("x = 1")).toBe(s.UNTITLED_NOTEBOOK)
    expect(s.notebookTitle("x = 1", { text: "x = 1", title: "x = 1" })).toBe(s.UNTITLED_NOTEBOOK)
    // A legacy echo of the old first-line algorithm clears when the heading goes.
    expect(s.notebookTitle("x = 2", { text: "x = 1", title: "x = 1" })).toBe(s.UNTITLED_NOTEBOOK)
    // An independent name survives edits of the text.
    expect(s.notebookTitle("x = 2", { text: "x = 1", title: "Lab notes" })).toBe("Lab notes")
    s.updateNotebook(nb.id, { text: "# Chem lab", title: "Chem lab" })
    expect(s.getNotebook(nb.id)?.title).toBe("Chem lab")
    s.deleteNotebook(nb.id)
    expect(s.getNotebook(nb.id)).toBeUndefined()
  })
})

describe("greek names", () => {
  it("shows names as symbols, leaves text alone", async () => {
    const { greekify, findGreek, prettyName } = await import("../../lib/notebook/greek")
    expect(prettyName("theta")).toBe("θ")
    expect(prettyName("Delta")).toBe("Δ")
    expect(prettyName("speed")).toBe("speed")
    expect(greekify('sin(theta) + solve("theta = 1")')).toBe('sin(θ) + solve("theta = 1")')
    expect(findGreek("omega = 2 * pi * f")).toEqual([
      [0, 5, "ω"],
      [12, 14, "π"],
    ])
    expect(findGreek("thetas = 1")).toEqual([])
  })

  it("work steps use the symbols", () => {
    const scope = { theta: 0.5 }
    const result = evaluateExpression("2 * theta", scope)
    expect(explainLine("w = 2 * theta =>", scope, {}, result)).toEqual({
      label: "w",
      steps: ["2 × θ", "2 × 0.5", "1"],
    })
  })
})

describe("readable results", async () => {
  const { formatResult, isComparison } = await import("../../lib/notebook/format")
  it("matrices show their values; column vectors read as transposed rows", () => {
    expect(
      formatResult({
        type: "table",
        value: [
          [1, 2],
          [3, 4],
        ],
      } as any),
    ).toBe("[[1, 2], [3, 4]]")
    expect(formatResult({ type: "table", value: [[0.5], [1.5], [0.5]] } as any)).toBe("[0.5, 1.5, 0.5]ᵀ")
    expect(formatResult({ type: "table", value: [{ a: 1 }, { a: 2 }] } as any)).toBe("table · 2 rows")
  })
  it("hides helper functions inside results", () => {
    expect(formatResult({ type: "object", value: { slope: 2.5, intercept: 1, predict: () => 0 } } as any)).toBe(
      "{ slope: 2.5, intercept: 1 }",
    )
  })
  it("spots comparisons at the top level only", () => {
    expect(isComparison("0.1 + 0.2 == 0.3")).toBe(true)
    expect(isComparison("x > 3")).toBe(true)
    expect(isComparison("a != b")).toBe(true)
    expect(isComparison("if(x > 3, 1, 2)")).toBe(false)
    expect(isComparison('solve("x = 3")')).toBe(false)
    expect(isComparison("total")).toBe(false)
  })
})
