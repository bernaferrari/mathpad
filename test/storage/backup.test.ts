import { describe, expect, it } from "vitest"
import { buildBackup, notebookFromFile, parseBackup, planImport, referencedImageIds } from "../../lib/notebook/backup"
import { parseImageLine, lineKind } from "../../lib/notebook/lines"

const nb = (id: string, text: string) => ({
  id,
  title: "t",
  text,
  decimal: "." as const,
  updatedAt: "2026-10-01T00:00:00.000Z",
})

describe("backup files", () => {
  it("round-trips notebooks and images", () => {
    const file = buildBackup(
      [nb("a", "x = 1")],
      { img1: { type: "image/webp", data: "AAAA" } },
      new Date("2026-10-24T00:00:00Z"),
    )
    expect(parseBackup(JSON.stringify(file))).toEqual(file)
  })

  it("rejects things that aren't MathPad backups", () => {
    expect(parseBackup("not json")).toBeNull()
    expect(parseBackup(JSON.stringify({ app: "other", version: 1, notebooks: [] }))).toBeNull()
    expect(parseBackup(JSON.stringify({ app: "mathpad", version: 2, notebooks: [] }))).toBeNull()
  })

  it("drops malformed entries instead of trusting them", () => {
    const parsed = parseBackup(
      JSON.stringify({
        app: "mathpad",
        version: 1,
        notebooks: [nb("ok", "y = 2"), { id: 5, text: "bad" }, null],
        images: {
          good: { type: "image/png", data: "AA" },
          "../evil": { type: "image/png", data: "AA" },
          svg: { type: "text/html", data: "AA" },
        },
      }),
    )!
    expect(parsed.notebooks.map((n) => n.id)).toEqual(["ok"])
    expect(parsed.skippedNotebooks).toEqual({ count: 2, labels: ["#2", "#3"] })
    expect(Object.keys(parsed.images)).toEqual(["good"])
  })
})

describe("importing never overwrites", () => {
  it("adds new, skips identical, copies changed", () => {
    let n = 0
    const plan = planImport(
      [nb("a", "x = 1"), nb("b", "y = 2")],
      [nb("a", "x = 1"), nb("b", "y = 3"), nb("c", "z = 4")],
      () => `new${++n}`,
    )
    expect(plan.skipped).toBe(1)
    expect(plan.copies).toBe(1)
    expect(plan.add.map((x) => [x.id, x.text])).toEqual([
      ["new1", "y = 3"],
      ["c", "z = 4"],
    ])
  })

  it("turns a text file into a notebook", () => {
    expect(notebookFromFile("lab-report_2.md", "﻿# Lab\r\nx = 1\r\n\r\n")).toEqual({
      title: "lab report 2",
      text: "# Lab\nx = 1",
    })
  })
})

describe("image lines", () => {
  it("accepts local and http(s) images on their own line", () => {
    expect(parseImageLine("![triangle](local:abc-123)")).toEqual({
      alt: "triangle",
      src: "local:abc-123",
      kind: "local",
    })
    expect(parseImageLine("  ![](https://example.org/a.png)  ")).toEqual({
      alt: "",
      src: "https://example.org/a.png",
      kind: "remote",
    })
    expect(lineKind("![x](local:a)")).toBe("image")
  })

  it("refuses anything that could run or embed code", () => {
    for (const bad of [
      "![x](javascript:alert(1))",
      "![x](data:image/svg+xml;base64,AA)",
      "![x](/relative.png)",
      "text ![x](local:a)",
      "![x](local:../a)",
    ]) {
      expect(parseImageLine(bad), bad).toBeNull()
    }
  })

  it("finds which images notebooks use", () => {
    expect([
      ...referencedImageIds([nb("a", "![p](local:one)\nx = 1\n![q](https://e.org/x.png)"), nb("b", "![r](local:two)")]),
    ]).toEqual(["one", "two"])
  })
})

describe("backup validation and id collisions", () => {
  it("reserves incoming ids while generating copies", () => {
    const candidates = ["a", "b", "copy"]
    const plan = planImport([nb("a", "old")], [nb("a", "new"), nb("b", "other")], () => candidates.shift()!)
    expect(plan.add.map((n) => n.id)).toEqual(["copy", "b"])
  })
  it("does not silently accept a broken id generator", () => {
    expect(() => planImport([nb("a", "old")], [nb("a", "new")], () => "a")).toThrow(/unique id/)
  })
  it("drops empty notebook ids and malformed image encodings", () => {
    const backup = parseBackup(
      JSON.stringify({
        app: "mathpad",
        version: 1,
        notebooks: [nb("", "bad"), nb("valid", "good")],
        images: { bad: { type: "image/png", data: "!!!" } },
      }),
    )!
    expect(backup.notebooks.map((n) => n.id)).toEqual(["valid"])
    expect(Object.keys(backup.images)).toEqual([])
  })
})

it("does not create another copy when the same conflicting revision is imported again", () => {
  const existing = [nb("a", "original")]
  const incoming = [nb("a", "changed")]
  const first = planImport(existing, incoming, () => "copy")
  const again = planImport([...existing, ...first.add], incoming, () => "another-copy")
  expect(again.add).toEqual([])
  expect(again.skipped).toBe(1)
})

it("restores identical text with a different decimal grammar once", () => {
  const existing = [nb("a", "sum([1,2]) =>")]
  const incoming = [{ ...existing[0], decimal: "," as const }]
  const first = planImport(existing, incoming, () => "copy")
  expect(first.add).toEqual([{ ...incoming[0], id: "copy" }])
  expect(planImport([...existing, ...first.add], incoming, () => "another").skipped).toBe(1)
})

it("skips prior backups exported in the display locale and preserves metadata changes", () => {
  const original = nb("a", "# Lab\nrate = 1.5\n[1,2;3,4]")
  const localized = { ...original, text: "# Lab\nrate = 1,5\n[[1;2];[3;4]]", decimal: "," as const }
  expect(planImport([original], [localized], () => "copy").skipped).toBe(1)
  expect(planImport([localized], [original], () => "copy").skipped).toBe(1)
  expect(planImport([original], [{ ...localized, folder: "Work" }], () => "copy").copies).toBe(1)
  expect(planImport([original], [{ ...localized, explicitTitle: "Lab" }], () => "copy").copies).toBe(1)
})
