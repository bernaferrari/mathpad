import { expect, it } from "vitest"
import { DataFrame } from "../../lib/dataframe"
import { transport } from "../../lib/math/transport"
import { loose } from "../support/loose"

it("transfers only a bounded preview and retains its full dimensions", () => {
  const columns = Array.from({ length: 12 }, (_, i) => `column${i}`)
  const rows = Array.from({ length: 12 }, (_, i) => Object.fromEntries(columns.map((c) => [c, `${c}-${i}`])))
  const frame = new DataFrame(rows, columns)
  const [display, shared] = loose(transport([frame, frame]))
  expect(shared).toBe(display)
  expect(display.text).toBe("DataFrame(12 rows)")
  expect(display.preview.totalRows).toBe(12)
  expect(display.preview.totalColumns).toBe(12)
  expect(display.preview.columns).toHaveLength(10)
  expect(display.preview.rows).toHaveLength(10)
  expect(display.preview.rows[9]).toHaveLength(10)
  expect(display.preview.rows[0][0]).toBe("column0-0")
})

it("shortens long text, displays missing cells and never transfers nested values", () => {
  const long = "a".repeat(500)
  const frame = new DataFrame([{ [long]: long, missing: null, nested: { secret: "x".repeat(5_000_000) } }])
  const { preview } = loose(transport(frame))
  expect(preview.columns[0]).toHaveLength(200)
  expect(preview.rows[0][0]).toHaveLength(200)
  expect(preview.rows[0].slice(1)).toEqual(["—", "[nested value]"])
  expect(preview.truncatedText).toBe(true)
})

it("accounts for preview text in the shared display budget", () => {
  const frame = new DataFrame([{ x: "a".repeat(200) }])
  expect(() => transport(["x".repeat(3_999_900), frame])).toThrow(/display text is too large/)
})

it("sort places null/undefined/NaN at the end regardless of direction", () => {
  const rows = [{ v: 3 }, { v: null }, { v: 1 }, { v: Number.NaN }, { v: 2 }]
  const frame = new DataFrame(rows as never, ["v"])
  const asc = frame.sort("v", true).data.map((r: any) => r.v)
  expect(asc.slice(0, 3)).toEqual([1, 2, 3])
  expect(
    asc.slice(3).every((v: unknown) => v === null || v === undefined || (typeof v === "number" && Number.isNaN(v))),
  ).toBe(true)
  const desc = frame.sort("v", false).data.map((r: any) => r.v)
  expect(desc.slice(0, 3)).toEqual([3, 2, 1])
  expect(
    desc.slice(3).every((v: unknown) => v === null || v === undefined || (typeof v === "number" && Number.isNaN(v))),
  ).toBe(true)
})
