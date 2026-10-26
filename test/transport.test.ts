import {expect, it} from "vitest"
import {transport} from "../lib/math/transport"

it("preserves shared values and strips computation-only methods", () => {
  const value = {data: [1,2], predict: () => 1}
  const copied = transport([value, value])
  expect(copied[0]).toBe(copied[1])
  expect(copied[0].data).toEqual([1,2])
  expect(copied[0].predict).toBeUndefined()
})
it("rejects oversized display data before browser structured cloning", () => {
  expect(() => transport(Array(10).fill("x".repeat(500_000)))).toThrow(/too large/)
})
