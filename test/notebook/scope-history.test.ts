import { describe, expect, it, vi } from "vitest"
import { ScopeReader, explanationScopes, type ScopeHistory } from "../../lib/math/scope-history"
import { MathEngine } from "../../lib/math-engine"

function document(lines: string[]) {
  return {
    textContent: lines.join("\n"),
    descendants(visit: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      let pos = 0
      for (const text of lines) {
        visit({ type: { name: "paragraph" }, textContent: text }, pos)
        pos += text.length + 2
      }
    },
  }
}

describe("scope history", () => {
  it("replays reassignment, deletion and function definitions in source order, including backwards reads", () => {
    const fn = { name: "f", params: ["x"], body: "x + a" }
    const history: ScopeHistory = {
      lines: [{ variable: ["a", 2] }, { function: ["f", fn] }, { variable: ["a"] }, { variable: ["a", 7] }],
    }
    const reader = new ScopeReader(history)
    expect(reader.at(-1)?.variables).toEqual({})
    expect(reader.at(0)?.functions).toEqual({})
    expect(reader.at(1)?.functions.f).toEqual(fn)
    expect(reader.at(2)?.variables).toEqual({})
    expect(reader.at(3)?.variables.a).toBe(7)
    expect(reader.at(0)?.variables.a).toBe(2)
    expect(reader.at(0)?.functions).toEqual({})
    expect(reader.at(9)).toBeUndefined()
    expect(reader.at(1)?.variables.a).toBe(2)
  })

  it("keeps own-name lookup safe for JavaScript prototype names", () => {
    const reader = new ScopeReader({ lines: [{ variable: ["__proto__", 2] }, { variable: ["constructor", 3] }] })
    const scope = reader.at(1)!
    expect(Object.getPrototypeOf(scope.variables)).toBeNull()
    expect(scope.variables.__proto__).toBe(2)
    expect(scope.variables.constructor).toBe(3)
  })

  it("projects numeric quantities and functions but removes stale numeric values on non-scalar reassignments", () => {
    const quantity = { __custom_type: "quantity", value: 2, unit: "m" }
    const fn = { name: "f", params: ["x"], body: "x + a" }
    const history: ScopeHistory = {
      lines: [
        { variable: ["a", 2] },
        { variable: ["a", [3, 4]] },
        { variable: ["length", quantity] },
        { function: ["f", fn] },
      ],
    }
    const projected = explanationScopes(history)
    const reader = new ScopeReader(projected)
    expect(reader.at(0)?.variables.a).toBe(2)
    expect(reader.at(1)?.variables).toEqual({})
    expect(reader.at(3)).toEqual({ variables: { length: quantity }, functions: { f: fn } })
    expect(new ScopeReader(history).at(1)?.variables.a).toEqual([3, 4])
  })

  it("stores one binding per assignment in a notebook that exceeded the former accumulated-scope cap", ({
    onTestFinished,
  }) => {
    // Exercise the full history even when the test runner is briefly descheduled.
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now())
    onTestFinished(() => clock.mockRestore())
    const lines = Array.from({ length: 1500 }, (_, i) => `v${i} = ${i}`)
    lines.push("v1499 + v0 =>")
    const { doc, cache } = new MathEngine().process(document(lines))
    expect(cache.limited).toBe(false)
    expect(doc.errors.size).toBe(0)
    expect([...doc.results.values()][0].value).toBe(1499)
    expect(cache.scopes.lines).toHaveLength(lines.length)
    expect(cache.scopes.lines.filter((line) => line.variable)).toHaveLength(1500)
    expect(Object.keys(new ScopeReader(cache.scopes).at(1500)!.variables)).toHaveLength(1500)
  })

  it("does not retain binding copies for notes or repeated answers", () => {
    const lines = ["a = 3", ...Array(1000).fill("// note"), "a =>"]
    const { cache } = new MathEngine().process(document(lines))
    expect(cache.scopes.lines.filter((line) => Object.keys(line).length)).toHaveLength(1)
  })

  it("bounds history by the notebook line limit and allows recovery after shortening", () => {
    const tooLong = new MathEngine().process(document([...Array(10001).fill("// note"), "2 + 2 =>"]))
    expect(tooLong.cache.limited).toBe(true)
    expect(tooLong.cache.scopes.lines).toHaveLength(10001)
    expect([...tooLong.doc.errors.values()][0]).toMatch(/memory limit/)
    const shortened = new MathEngine().process(document(["2 + 2 =>"]), tooLong.cache)
    expect(shortened.cache.limited).toBe(false)
    expect([...shortened.doc.results.values()][0].value).toBe(4)
  })

  it("restores prefixes without leaking removed definitions or mutating previous histories", () => {
    const first = new MathEngine().process(document(["x = 2", "f(t) = t + x", "x = 4", "f(3) =>"]))
    const oldScopes = JSON.stringify(first.cache.scopes)
    const edited = document(["x = 2", "f(t) = t + x", "x = missing", "f(3) =>"])
    const incremental = new MathEngine().process(edited, first.cache)
    const fresh = new MathEngine().process(edited)
    expect(incremental.doc).toEqual(fresh.doc)
    expect(incremental.cache.scopes).toEqual(fresh.cache.scopes)
    expect(JSON.stringify(first.cache.scopes)).toBe(oldScopes)
    expect(new ScopeReader(first.cache.scopes).at(3)?.variables.x).toBe(4)
    expect(new ScopeReader(incremental.cache.scopes).at(3)?.variables.x).toBeUndefined()
  })
})
