import { describe, expect, it } from "vitest"
import { ExecutionBudget } from "@/lib/math/limits"
import { sampleGraphGrid } from "@/lib/notebook/graph-samples"
import { evaluateExpression } from "@/lib/calculator"
import { sampleSelection } from "@/lib/notebook/selection-graph"
import { selectionExpression } from "@/lib/notebook/selection-graph-types"

function scope(lines: string[]) {
  const variables: Record<string, unknown> = Object.create(null)
  for (const line of lines) {
    const [name, expr] = line.split("=").map((s) => s.trim())
    variables[name] = evaluateExpression(expr, variables).value
  }
  return variables
}

describe("selectionExpression", () => {
  it("takes the right-hand side of a whole selected line", () => {
    const line = "T = 2π sqrt(L/g) => 4.01 s"
    expect(selectionExpression(line, 0, line.length)).toEqual({ expression: "2π sqrt(L/g)" })
  })
  it("keeps a function's parameters free", () => {
    const line = "f(x) = x^2 - 4"
    expect(selectionExpression(line, 0, line.length)).toEqual({ expression: "x^2 - 4", params: ["x"] })
  })
  it("refuses half expressions, bare names and numbers", () => {
    expect(selectionExpression("y = (a + b) * c", 4, 10)).toBeNull()
    expect(selectionExpression("y = a + b", 4, 5)).toBeNull()
    expect(selectionExpression("y = 2 + 3", 4, 9)).toBeNull()
    expect(selectionExpression("solve(x^2 = 4)", 6, 13)).toBeNull()
    expect(selectionExpression("T = 2π sqrt(L/g)", 4, 10)).toBeNull()
    expect(selectionExpression("y = 12x + 3", 5, 11)).toBeNull()
  })
})

describe("sampleSelection", () => {
  it("runs a free name over −10…10", () => {
    const g = sampleSelection("x^2 - 4", Object.create(null), Object.create(null))!
    expect(g.variable).toBe("x")
    expect(g.free).toBe(true)
    expect([g.min, g.max]).toEqual([-10, 10])
    expect(g.points[(g.points.length - 1) / 2]).toBeCloseTo(-4)
    expect(g.current).toBeNull()
  })
  it("runs a notebook value from 0 to twice it and marks its point", () => {
    const vars = scope(["L = 4 m", "g = 9.81 m/s^2"])
    const g = sampleSelection("2π sqrt(L/g)", vars, Object.create(null))!
    expect(g.candidates).toEqual(["L", "g"])
    expect(g.variable).toBe("L")
    expect([g.min, g.max]).toEqual([0, 8])
    expect(g.xUnit).toBe("m")
    expect(g.yUnit).toBe("s")
    expect(g.current!.x).toBe(4)
    expect(g.current!.y).toBeCloseTo(4.012, 2)
    const byG = sampleSelection("2π sqrt(L/g)", vars, Object.create(null), { variable: "g" })!
    expect(byG.variable).toBe("g")
    expect(byG.max).toBeCloseTo(19.62)
  })
  it("treats parameters as free even when an outer value exists", () => {
    const vars = scope(["x = 3"])
    const g = sampleSelection("x^2", vars, Object.create(null), { params: ["x"] })!
    expect(g.free).toBe(true)
    expect(g.min).toBe(-10)
  })
  it("gives up on two unknowns, constants alone, and inputs that cancel", () => {
    expect(sampleSelection("x + y", Object.create(null), Object.create(null))).toBeNull()
    expect(sampleSelection("pi * 2", Object.create(null), Object.create(null))).toBeNull()
    expect(sampleSelection("x - x", Object.create(null), Object.create(null))).toBeNull()
  })
  it("leaves gaps where the expression is undefined", () => {
    const g = sampleSelection("1/x", Object.create(null), Object.create(null))!
    expect(g.points[(g.points.length - 1) / 2]).toBeNull()
    expect(g.points[0]).toBeCloseTo(-0.1)
  })
})

it("keeps a complete graph across both endpoints when further samples exceed the budget", () => {
  const budget = new ExecutionBudget(30, Infinity)
  const grid = sampleGraphGrid(
    -1,
    1,
    160,
    (x) => {
      budget.operations++
      return x * x
    },
    budget,
  )
  expect(grid).toHaveLength(21)
  expect([grid[0], grid[10], grid[20]]).toEqual([1, 0, 1])
})
