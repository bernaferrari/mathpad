import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { CATALOG, expectsUnit, searchSuggestions, userSuggestions } from "../../lib/notebook/suggestions"

const labels = (q: string, user = userSuggestions({}, {})) => searchSuggestions(q, user).map((s) => s.label)

describe("suggestion catalog", () => {
  it.each(CATALOG.filter((s) => s.example).map((s) => [s.label, s.example!]))(
    "%s example works: %s",
    (_label, example) => {
      const r = evaluateExpression(example, {})
      expect(r.type, `${example} → ${JSON.stringify(r.value)}`).not.toBe("error")
    },
  )

  it.each(CATALOG.filter((s) => s.example).map((s) => [s.label, s.example!]))(
    "%s exampleResult matches the live answer",
    async (_label, example) => {
      const { formatResult } = await import("../../lib/notebook/format")
      const r = evaluateExpression(example, {})
      const item = CATALOG.find((s) => s.example === example)!
      expect(item.exampleResult, `${example} → ${JSON.stringify(r.value)}`).toBe(formatResult(r))
    },
  )

  it("has unique labels", () => {
    const all = CATALOG.map((s) => s.label)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe("search by spelling and meaning", () => {
  it("prefix match on the name", () => {
    expect(labels("sq")[0]).toBe("sqrt")
    expect(labels("med")[0]).toBe("median")
  })

  it("finds functions by what they do", () => {
    expect(labels("root")).toContain("sqrt")
    expect(labels("average")[0]).toBe("mean")
    expect(labels("avg")[0]).toBe("mean")
    expect(labels("derivative")[0]).toBe("deriv")
    expect(labels("integral")[0]).toBe("integrate")
  })

  it("finds units by short or long name", () => {
    expect(labels("mi")).toEqual(expect.arrayContaining(["miles", "min"]))
    expect(labels("kilo")).toEqual(expect.arrayContaining(["km", "kg"]))
    expect(labels("fahr")[0]).toBe("F")
  })

  it("puts the notebook's own names first", () => {
    const user = userSuggestions({ speed: 12, spread: 3 }, { sq: { name: "sq", params: ["x"], body: "x^2" } })
    expect(labels("sp", user).slice(0, 2).sort()).toEqual(["speed", "spread"])
    expect(labels("sq", user)[0]).toBe("sq")
  })

  it("one letter only suggests the notebook's own names", () => {
    expect(labels("s")).toEqual([])
    expect(labels("s", userSuggestions({ speed: 1 }, {}))).toEqual(["speed"])
  })

  it("stays quiet when the word is already complete", () => {
    expect(labels("speed", userSuggestions({ speed: 1 }, {}))).toEqual([])
    expect(labels("km")).toEqual([])
    // Functions still offer to add the brackets
    expect(labels("sqrt")[0]).toBe("sqrt")
  })

  it("offers editable structures with snippets, even on an exact match", () => {
    const fraction = searchSuggestions("fraction", [])[0]
    expect(fraction.kind).toBe("structure")
    expect(fraction.snippet).toBe("(${1:a})/(${2:b})")
    // Exact-match names with a snippet still complete — accepting inserts the structure.
    expect(searchSuggestions("fraction", []).length).toBeGreaterThan(0)
    expect(searchSuggestions("matrix", [])[0].snippet).toBe("[[${1:a}, ${2:b}], [${3:c}, ${4:d}]]")
    // `integral` still selects the integrate function, not the definite-integral structure.
    expect(searchSuggestions("integral", [])[0].label).toBe("integrate")
    // The notebook's own names keep priority over structures while typing.
    expect(searchSuggestions("fract", userSuggestions({ fraction: 1 }, {}))[0].kind).toBe("variable")
  })

  it("prefers units after a number or `in`", () => {
    expect(expectsUnit("5 km in ")).toBe(true)
    expect(expectsUnit("12")).toBe(true)
    expect(expectsUnit("mean(")).toBe(false)
    expect(searchSuggestions("mi", [], { expectUnit: true })[0].label).toBe("miles")
    expect(searchSuggestions("mi", [])[0].label).toBe("min")
  })
})
