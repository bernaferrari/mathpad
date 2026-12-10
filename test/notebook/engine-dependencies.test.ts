import { afterEach, describe, expect, it, vi } from "vitest"
import { MathEngine } from "../../lib/math-engine"
import { ExecutionBudget } from "../../lib/math/limits"
import * as evaluator from "../../lib/math/expression"

function document(lines: string[], offset = 0) {
  return {
    textContent: lines.join("\n"),
    descendants(visit: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      let pos = offset
      for (const text of lines) {
        visit({ type: { name: "paragraph" }, textContent: text }, pos)
        pos += text.length + 2
      }
    },
  }
}
const answers = (result: ReturnType<MathEngine["process"]>) =>
  [...result.doc.results.values()].map((result) => result.value)
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("dependency-aware notebook calculation", () => {
  it("skips an unrelated expensive expression below an edited value while updating its transitive dependents", () => {
    const lines = ["a = 2", "b = a * 3", "sum(1..1500) =>", "c = b + 1", "c =>"]
    const first = new MathEngine().process(document(lines))
    const evaluation = vi.spyOn(evaluator, "evaluateExpression")
    const assignments = vi.spyOn(evaluator, "parseVariableAssignment")
    lines[0] = "a = 20"
    const next = new MathEngine().process(document(lines), first.cache)
    expect(answers(next)).toEqual([1125750, 61])
    expect(evaluation.mock.calls.map((call) => call[0])).not.toContain("sum(1..1500)")
    expect(assignments.mock.calls.map((call) => call[0])).toEqual(["a = 20", "b = a * 3", "c = b + 1"])
    expect([...next.doc.results.values()][0]).toBe([...first.doc.results.values()][0])
    expect(next.doc).toEqual(new MathEngine().process(document(lines)).doc)
  })
})

it("reuses calculations after note edits, insertions, deletions and position shifts", () => {
  const lines = ["// note", "a = 2", "b = a * 3", "sum(1..1500) =>", "b =>"]
  let previous = new MathEngine().process(document(lines))
  const evaluation = vi.spyOn(evaluator, "evaluateExpression")
  const assignments = vi.spyOn(evaluator, "parseVariableAssignment")
  for (const source of [["// longer note", ...lines.slice(1)], ["// inserted", ...lines], lines.slice(1)]) {
    const next = new MathEngine().process(document(source, 10), previous.cache)
    expect(evaluation).not.toHaveBeenCalled()
    expect(assignments).not.toHaveBeenCalled()
    expect(answers(next)).toEqual([1125750, 6])
    expect([...next.doc.results.keys()]).not.toEqual([...previous.doc.results.keys()])
    previous = next
  }
})

it("stops invalidation at independent repeated redefinitions", () => {
  const lines = ["x = 1", "first = x + 1", "x = 5", "x = 5", "last = x + 1", "last =>"]
  const first = new MathEngine().process(document(lines))
  const assignment = vi.spyOn(evaluator, "parseVariableAssignment")
  lines[0] = "x = 2"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(assignment.mock.calls.map((call) => call[0])).toEqual(["x = 2", "first = x + 1"])
  expect(next.doc.variables.first).toBe(3)
  expect(next.doc.variables.last).toBe(6)
  expect(next.doc).toEqual(new MathEngine().process(document(lines)).doc)
})

it("reuses a function result when an unrelated global changes", () => {
  const lines = ["unrelated = 1", "a = 2", "f(t) = t * a", "g(t) = f(t) + a", "g(3) =>"]
  const first = new MathEngine().process(document(lines))
  const evaluation = vi.spyOn(evaluator, "evaluateExpression")
  lines[0] = "unrelated = 9"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(evaluation).not.toHaveBeenCalled()
  expect(answers(next)).toEqual([8])
  expect([...next.doc.results.values()][0]).toBe([...first.doc.results.values()][0])
})

it.each([
  [["a = 2", "f(t) = a*t", "g = f", "g(3) =>"], 0, "a = 4"],
  [["f(t) = t*2", "g = f", "f(t) = t*3", "g(3) =>"], 0, "f(t) = t*4"],
  [["f(t) = t*2", "g = f", "f(t) = t*3", "g(3) =>"], 2, "f(t) = t*4"],
  [["a = 2", 'q = "x+a=5"', "solve(q) =>"], 0, "a = 4"],
  [["a = 2", 'deriv("a*x",0) =>'], 0, "a = 4"],
  [["x = 1", "y = x", "x = 5", "x =>"], 0, "x = 2"],
  [["x = 1000000000000", "x + 1 =>"], 0, "x = 1000000000001"],
  [["x = 1", "x += 2", "x =>"], 0, "x = 3"],
  [["x = 1", "y = x + 2", "x = missing", "y + x =>"], 2, "x = 5"],
  [["x = 1", "y = x + 2", "x = 5", "y + x =>"], 0, "x = missing"],
  [["a = 2", "2a + 1 =>", "what is a + 1 =>"], 0, "a = 3"],
  [["a = 2 km", "a in m =>"], 0, "a = 3 km"],
  [["x = 9", "g(t) = x + t", "f(x) = g(2)", "f(3) + g(2) =>"], 0, "x = 10"],
  [["x = 9", "g(t) = x + t", "f(x) = g(2)", "h(t) = g(2)", "f(3) + h(2) =>"], 0, "x = 10"],
  [["a = 2", "f(t) = a*t", "first([f])(3) =>"], 0, "a = 4"],
  [["a = 2", "f(t) = a*t", "box = {fn: f}", "box.fn(3) =>"], 0, "a = 4"],
  [["a = 2", "f(t) = a*t", "F(3) =>", "f(3) =>"], 0, "a = 4"],
  [["f(t) = t*2", "x = 2", "x(3) =>"], 1, "x = 4"],
  [["a = 2", "f(t) = a*t", "f(3) =>"], 1, "// removed function"],
  [["a = 2", "a + missing =>", "sum(1..1500) =>"], 0, "missing = 3"],
  [["a = 2", "a + 1 =>", "a = 7", "a + 1 =>"], 2, "// removed assignment"],
  [["a = 2", 'q = "x+a=5"', "q | solve =>"], 0, "a = 4"],
] as const)("matches fresh evaluation for %j edited at %s", (source, index, replacement) => {
  const lines: string[] = [...source]
  const first = new MathEngine().process(document(lines))
  lines[index] = replacement
  const cached = new MathEngine().process(document(lines), first.cache)
  const fresh = new MathEngine().process(document(lines))
  expect(cached.doc).toEqual(fresh.doc)
  expect(cached.cache.scopes).toEqual(fresh.cache.scopes)
})

it("reevaluates opaque random callbacks after an unrelated edit", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0.25)
  const lines = ["a = 1", "s = normal().sample", "s() =>"]
  const first = new MathEngine().process(document(lines))
  random.mockReturnValue(0.5)
  lines[0] = "a = 2"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(answers(next)).toEqual(answers(new MathEngine().process(document(lines))))
  expect(answers(next)).not.toEqual(answers(first))
  expect(next.cache.lines[2].dependencies).toBeNull()
})

it("reevaluates relative-date NLP after an unrelated edit", () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"))
  const lines = ["a = 1", "3 days ago =>"]
  const first = new MathEngine().process(document(lines))
  vi.setSystemTime(new Date("2026-01-02T12:00:00Z"))
  lines[0] = "a = 2"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(answers(next)).toEqual(answers(new MathEngine().process(document(lines))))
  expect(answers(next)).not.toEqual(answers(first))
})

it("reevaluates aliases used as dynamic pipe parameters", () => {
  const lines = ["wave(t) = t*2", "o = {fn: wave}", "apply(g) = 2 | g", "wave(t) = t*3", "apply(o.fn) =>"]
  const first = new MathEngine().process(document(lines))
  lines[3] = "wave(t) = t*4"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(next.doc).toEqual(new MathEngine().process(document(lines)).doc)
  expect(answers(next)).toEqual([8])
})

it("charges reused calculations to the shared operation budget", () => {
  const lines = ["sum(map(1..1500, it*it)) =>", "a = 1", "a + 1 =>"]
  const first = new MathEngine().process(document(lines))
  const check = vi.spyOn(ExecutionBudget.prototype, "check")
  const evaluate = vi.spyOn(evaluator, "evaluateExpression")
  lines[1] = "a = 2"
  const next = new MathEngine().process(document(lines), first.cache)
  expect(evaluate.mock.calls.map((call) => call[0])).not.toContain("sum(map(1..1500, it*it))")
  expect(check.mock.calls[0][0]).toBe(first.cache.lines[0].operations)
  expect(next.cache.lines[0].operations).toBe(first.cache.lines[0].operations)
  expect(next.cache.lines[0].operations).toBeGreaterThan(1000)
})

it("invalidates downstream results when an exact value changes below double precision", () => {
  const engine = new MathEngine()
  const first = engine.process(document(["x = 0.99999999999999999", "x < 1 =>"]))
  const second = engine.process(document(["x = 1.00000000000000001", "x < 1 =>"]), first.cache)
  const restored = engine.process(document(["x = 1.00000000000000001", "x < 1 =>"]), second.cache)
  expect(first.doc.variables.x).toBe(second.doc.variables.x)
  expect([...first.doc.results.values()][0].value).toBe(1)
  expect([...second.doc.results.values()][0].value).toBe(0)
  expect(evaluator.evaluateExpression("x > 1", restored.doc.variables).value).toBe(1)
})

it("invalidates cached answers when a symbol changes to its rounded decimal", () => {
  const engine = new MathEngine()
  const first = engine.process(document(["angle = pi", "angle == pi =>"]))
  const second = engine.process(document(["angle = 3.141592653589793", "angle == pi =>"]), first.cache)
  expect(first.doc.variables.angle).toBe(second.doc.variables.angle)
  expect(answers(first)).toEqual([1])
  expect(answers(second)).toEqual([0])
})
