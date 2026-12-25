import { describe, expect, it } from "vitest"
import { evaluateExpression } from "../../../lib/calculator"
import { MathEngine } from "../../../lib/math-engine"
import { explainLine } from "../../../lib/notebook/explain"

const evaluate = (source: string, variables = {}) => evaluateExpression(source, variables)

function notebook(...lines: string[]) {
  return {
    textContent: lines.join("\n"),
    descendants(visit: (node: { type: { name: string }; textContent: string }, position: number) => void) {
      let position = 0
      for (const line of lines) {
        visit({ type: { name: "paragraph" }, textContent: line }, position)
        position += line.length + 2
      }
    },
  }
}

describe("project review regressions", () => {
  it("keeps rational factors equivalent to the original polynomial", () => {
    const result = evaluate("factor(8*x^2+2*x-3)")
    expect(result.type).toBe("string")
    for (const x of [-2, 0, 1, 3]) {
      expect(evaluate(String(result.value), { x }).value).toBe(8 * x * x + 2 * x - 3)
    }
  })

  it("shadows the outer value inside indexed sums", () => {
    expect(evaluate("sum(x,x,1,100)", { x: 10 }).value).toBe(5050)
    expect(evaluate("sum(x^2,x,1,3)", { x: 10 }).value).toBe(14)
    expect(evaluate("sum(2,x,1,4)", { x: 10 }).value).toBe(17)
  })

  it("invalidates expressions that parse quoted math against the scope", () => {
    const expression = 'limit("a*x",x,1) =>'
    const engine = new MathEngine()
    const first = engine.process(notebook("a = 2", expression))
    const { doc } = engine.process(notebook("a = 3", expression), first.cache)
    expect([...doc.results.values()][0]?.value).toBe(3)
  })

  it("respects the range of inverse operations", () => {
    expect(evaluate("solve(sqrt(x)=-abs(a),x)").notice).toContain("only when")
    expect(evaluate("solve(sin(x)=a,x)").notice).toContain("k is any integer")
  })

  it("preserves representable fractions in linear roots", () => {
    expect(evaluate('solve("x=1000000000000.25") - 1000000000000').value).toBe(0.25)
  })

  it("groups a negative literal as the base of a power", () => {
    const result = evaluate("simplify((-2)^x)")
    expect(evaluate(String(result.value), { x: 2 }).value).toBe(4)
  })

  it("checks the limiting value independently of the value at the point", () => {
    expect(evaluate("limit(if(x==0,0,1+1e12*x),x,0)").value).toBeCloseTo(1, 8)
  })

  it("keeps bound variables in displayed working", () => {
    const source = "deriv(x^2,x,2)"
    const scope = { x: 10 }
    const work = explainLine(source + " =>", scope, {}, evaluate(source, scope))
    expect(work?.steps).toEqual([source, "2 × 2", "4"])
  })

  it("keeps pivots in independently scaled rows", () => {
    expect(evaluate("rank([[1,0],[0,1e-12]])").value).toBe(2)
    expect(evaluate("rref([[1,0],[0,1e-12]])").value).toEqual([
      [1, 0],
      [0, 1],
    ])
  })

  it("retains the output schema of an empty grouped frame", () => {
    expect(evaluate('dataframe([["k","v"],[1,2]]).head(0).groupBy("k").agg({v:"sum"}).col("v_sum")').value).toEqual([])
  })

  it("rejects duplicate CSV headers instead of silently renaming them", () => {
    expect(evaluate('read_csv("a,a\\n1,2")').type).toBe("error")
  })
})

it("draws true implicit roots and excludes a reciprocal pole", () => {
  const pole = evaluate('implicit("1/(x-0.1)=0")')
  expect(pole.value).toMatchObject({ segments: [] })
  const line = evaluate('implicit("(x-y)^2=0")')
  expect(line.type).toBe("plot")
  expect(line.value).toMatchObject({ segments: expect.arrayContaining([expect.arrayContaining([expect.any(Number)])]) })
  const segments = (line.value as { segments: number[][] }).segments
  expect(segments.length).toBeGreaterThan(20)
  expect(segments.every(([x1, y1, x2, y2]) => Math.abs(x1 - y1) < 1e-9 && Math.abs(x2 - y2) < 1e-9)).toBe(true)
})
