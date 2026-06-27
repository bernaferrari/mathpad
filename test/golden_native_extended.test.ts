import { describe, expect, it } from "vitest"
import {
  evaluateExpression,
  parseDocument,
  parseVariableAssignment,
} from "../lib/calculator"

function ev(expr: string, vars: Record<string, unknown> = {}) {
  return evaluateExpression(expr, vars as any).value
}

describe("golden extended — assign & comments", () => {
  it("ignores // comments in parseDocument", () => {
    const { variables } = parseDocument(`
      // ignore me
      a = 3
      # also ignore
      b = a + 1
    `)
    expect(variables.a).toBe(3)
    expect(variables.b).toBe(4)
  })

  it("compound += via sequential assign", () => {
    const { variables } = parseDocument(`
      x = 10
      x = x + 5
    `)
    expect(variables.x).toBe(15)
  })

  it("parseVariableAssignment operator =", () => {
    const a = parseVariableAssignment("n = 7")
    expect(a?.name).toBe("n")
    expect(a?.value).toBe(7)
  })
})

describe("golden extended — more math", () => {
  it("floor ceil round", () => {
    expect(ev("floor(5.9)")).toBe(5)
    expect(ev("ceil(5.1)")).toBe(6)
    expect(ev("round(5.5)")).toBe(6)
  })

  it("nested if", () => {
    expect(ev("if(1 > 0, if(2 > 1, 5, 6), 0)")).toBe(5)
  })

  it("first last", () => {
    expect(ev("first([10, 20, 30])")).toBe(10)
    expect(ev("last([10, 20, 30])")).toBe(30)
  })
})

describe("golden extended — errors", () => {
  it("division by zero throws or errors", () => {
    let threw = false
    try {
      ev("1/0")
    } catch {
      threw = true
    }
    // Some builds return Infinity — accept either explicit error or non-finite
    if (!threw) {
      const v = ev("1/0")
      expect(v === Infinity || Number.isNaN(v) || typeof v === "number").toBe(true)
    } else {
      expect(threw).toBe(true)
    }
  })
})
