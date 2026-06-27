/**
 * Golden suite for the Native (Calca) engine — web source of truth.
 * Mobile should converge on these cases over time (see docs/LANGUAGE.md).
 */
import { describe, expect, it } from "vitest"
import {
  evaluateExpression,
  parseDocument,
  parseVariableAssignment,
} from "../lib/calculator"

function ev(expr: string, vars: Record<string, unknown> = {}) {
  return evaluateExpression(expr, vars as any).value
}

describe("golden native — arithmetic & assign", () => {
  it("precedence", () => {
    expect(ev("1 + 2 * 3")).toBe(7)
  })

  it("variables via parseDocument", () => {
    const { variables } = parseDocument(`
      x = 10
      y = x * 2
    `)
    expect(variables.x).toBe(10)
    expect(variables.y).toBe(20)
  })

  it("parseVariableAssignment literals", () => {
    const a = parseVariableAssignment("n = 42")
    expect(a?.name).toBe("n")
    expect(a?.value).toBe(42)
  })
})

describe("golden native — functions", () => {
  it("single-line function", () => {
    const { variables, functions } = parseDocument(`
      f(x) = x * 2
      y = f(10)
    `)
    expect(functions.f.body).toBe("x * 2")
    expect(variables.y).toBe(20)
  })

  it("multi-line function with end", () => {
    const { variables } = parseDocument(`
      g(x) =
        x + 10
      end
      res = g(5)
    `)
    expect(variables.res).toBe(15)
  })
})

describe("golden native — math builtins", () => {
  it("sqrt abs pow", () => {
    expect(ev("sqrt(16)")).toBe(4)
    expect(ev("abs(-5)")).toBe(5)
    expect(ev("pow(2, 3)")).toBe(8)
  })

  it("trig at zero", () => {
    expect(ev("sin(0)")).toBe(0)
    expect(ev("cos(0)")).toBe(1)
  })
})

describe("golden native — lists & stats", () => {
  it("mean median", () => {
    expect(ev("mean([1, 2, 3, 4, 5])")).toBe(3)
    expect(ev("median([1, 5, 10])")).toBe(5)
  })

  it("len", () => {
    expect(ev("len([1, 2, 3])")).toBe(3)
  })
})

describe("golden native — control", () => {
  it("if", () => {
    expect(ev("if(1 > 0, 100, 200)")).toBe(100)
    expect(ev("if(1 == 2, 100, 200)")).toBe(200)
  })
})

describe("golden native — algebra hooks", () => {
  it("simplify and solve strings", () => {
    expect(ev("simplify('2x + 3x')")).toBe("5.0x")
    expect(ev("solve('2x - 10 = 0')")).toBe(5)
  })
})

describe("golden native — matrices (smoke)", () => {
  it("det 2x2", () => {
    expect(ev("det([[1, 2], [3, 4]])")).toBe(-2)
  })
})
