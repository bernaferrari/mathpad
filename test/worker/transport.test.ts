import { expect, it } from "vitest"
import { transport } from "../../lib/math/transport"
import { loose } from "../support/loose"

it("preserves shared values and strips computation-only methods", () => {
  const value = { data: [1, 2], predict: () => 1 }
  const copied = loose(transport([value, value]))
  expect(copied[0]).toBe(copied[1])
  expect(copied[0].data).toEqual([1, 2])
  expect(copied[0].predict).toBeUndefined()
})
it("rejects oversized display data before browser structured cloning", () => {
  expect(() => transport(Array(10).fill("x".repeat(500_000)))).toThrow(/too large/)
})
it("counts map keys and object property names in the transfer budget", () => {
  const oversized = "x".repeat(4_000_001)
  expect(() => transport(new Map([[oversized, 1]]))).toThrow(/too large/)
  expect(() => transport({ [oversized]: 1 })).toThrow(/too large/)
})
it("rejects an enormous sparse array before allocating its transferred representation", () => {
  const sparse: unknown[] = []
  sparse.length = 1_000_001
  sparse[0] = 1
  expect(() => transport(sparse)).toThrow(/too large/)
})
it("preserves the length and holes of sparse arrays within the limit", () => {
  const sparse: unknown[] = []
  sparse.length = 3
  sparse[0] = 1
  const copy = loose(transport(sparse))
  expect(copy).toHaveLength(3)
  expect(1 in copy).toBe(false)
})
