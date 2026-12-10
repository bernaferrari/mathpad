import { expect, it } from "vitest"
import { negate } from "../../lib/math/operations"
import { assertFiniteValue, compareValues } from "../../lib/math/values"
import { createBuiltins } from "../../lib/math/builtins"
import { evaluateAst, parseExpression } from "../../lib/calculator"
import { ExecutionBudget } from "../../lib/math/limits"

function sharedTree() {
  let tree: unknown[] = [1]
  for (let i = 0; i < 17; i++) tree = [tree, tree]
  return tree
}

it("checks expanded size before negating a shared array tree", () => {
  expect(() => negate(sharedTree())).toThrow(/too large/)
})
it("checks expanded size before comparing a shared array tree", () => {
  const tree = sharedTree()
  expect(() => compareValues("==", tree, tree, (_op, a, b) => a === b)).toThrow(/too large/)
})
it("validates Map keys and values, including grouped dataframe data", () => {
  expect(() => assertFiniteValue(new Map([["row", [NaN]]]))).toThrow(/undefined/)
  expect(() => assertFiniteValue(new Map([["row", sharedTree()]]))).toThrow(/too large/)
  const cyclic = new Map()
  cyclic.set("self", cyclic)
  expect(() => assertFiniteValue(cyclic)).toThrow(/Cyclic/)
})
it("counts repeated property names in expanded values before JSON serialization", () => {
  const row = { ["column".repeat(20_000)]: 1 }
  expect(() => assertFiniteValue(Array(10).fill(row))).toThrow(/too large/)
})

it("bounds recursive builtin arguments before mapping them", () => {
  const unused = (): never => {
    throw new Error("Unexpected runtime call")
  }
  const { functions } = createBuiltins({ evaluateAst: unused, callableFromValue: unused, solve: unused })
  const context = { variables: {}, evaluateAst: unused, opsCount: 0, startTime: 0, depth: 0 }
  for (const name of ["abs", "round", "floor", "ceil", "upper"])
    expect(() => functions[name]([sharedTree()], context)).toThrow(/too large/)
})
it("bounds unit conversion before expanding a shared array tree", () => {
  let tree: unknown = { __custom_type: "quantity", val: 1, unit: "m" }
  for (let i = 0; i < 17; i++) tree = [tree, tree]
  expect(() =>
    evaluateAst(parseExpression("tree in cm"), {
      variables: { tree },
      customFunctions: {},
      budget: new ExecutionBudget(),
      depth: 0,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
    }),
  ).toThrow(/too large/)
})
