import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { addNotebooks, createNotebook, getNotebook, listNotebooks, updateNotebook } from "../../lib/notebook/storage"

const KEY = "mathpad.notebooks"
const valid = { id: "one", title: "Notes", text: "x = 1", decimal: "." as const, updatedAt: "2026-10-01T00:00:00.000Z" }
const RECORD_KEY = `${KEY}.revision:v2:base`
const seed = () =>
  data.set(RECORD_KEY, JSON.stringify({ version: 2, id: valid.id, revision: "base", parent: null, notebook: valid }))
let data: Map<string, string>
beforeEach(() => {
  data = new Map()
  vi.stubGlobal("window", {})
  vi.stubGlobal("localStorage", {
    get length() {
      return data.size
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("durable notebook storage", () => {
  it.each([
    "",
    "bad json",
    "null",
    "{}",
    "[null]",
    JSON.stringify([{ ...valid, text: 5 }]),
    JSON.stringify([{ ...valid, updatedAt: "not a date" }]),
    JSON.stringify([valid, valid]),
  ])("preserves damaged library data instead of silently overwriting it: %s", (raw) => {
    data.set(RECORD_KEY, raw)
    expect(() => listNotebooks()).toThrow(/saved notebook revisions/i)
    expect(() => createNotebook({ title: "New", text: "new" })).toThrow()
    expect(data.get(RECORD_KEY)).toBe(raw)
  })
  it.each([
    { revision: "different-key" },
    { notebook: { ...valid, id: "some-other-notebook" } },
    { notebook: { ...valid, text: "", textRef: "" } },
    { notebook: { ...valid, text: "", textRef: "other" } },
  ])("rejects inconsistent saved revision metadata before reading or overwriting it: %j", (patch) => {
    data.set(
      RECORD_KEY,
      JSON.stringify({ version: 2, id: valid.id, revision: "base", parent: null, notebook: valid, ...patch }),
    )
    data.set(`${KEY}.spill:other`, "another notebook’s work")
    const before = [...data]
    expect(() => listNotebooks()).toThrow(/saved notebook revisions/i)
    expect(() => updateNotebook(valid.id, { text: "replacement" })).toThrow()
    expect([...data]).toEqual(before)
  })
  it("keeps the existing library when a write exceeds the quota", () => {
    seed()
    localStorage.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError")
    }
    expect(() => updateNotebook(valid.id, { text: "new edits" })).toThrow(/storage.*full/i)
    expect(getNotebook(valid.id)?.text).toBe("x = 1")
  })
  it("reports blocked storage without replacing it with an empty library", () => {
    Object.defineProperty(localStorage, "length", {
      get() {
        throw new DOMException("Blocked", "SecurityError")
      },
    })
    expect(() => listNotebooks()).toThrow(/storage.*unavailable/i)
  })
  it("rejects conflicting imports in one atomic write", async () => {
    seed()
    await expect(
      addNotebooks([
        { ...valid, id: "two" },
        { ...valid, text: "changed" },
      ]),
    ).rejects.toThrow(/already exists/i)
    expect(listNotebooks()).toHaveLength(1)
    expect(getNotebook(valid.id)?.text).toBe("x = 1")
  })
})

describe("autosave recovery", () => {
  it("retains the latest draft after quota failure, then retries it successfully", async () => {
    const { NotebookAutosave } = await import("../../lib/notebook/autosave")
    seed()
    const save = new NotebookAutosave()
    save.queue(valid.id, "# Draft\nx = 9")
    const write = localStorage.setItem
    localStorage.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError")
    }
    expect(() => save.flush()).toThrow()
    expect(save.pending?.text).toContain("x = 9")
    save.queue(valid.id, "# Latest draft\nx = 10")
    localStorage.setItem = write
    save.flush()
    expect(save.pending).toBeNull()
    expect(getNotebook(valid.id)?.text).toContain("x = 10")
  })
  it("retains edits when a notebook was deleted by another tab", async () => {
    const { NotebookAutosave } = await import("../../lib/notebook/autosave")
    const save = new NotebookAutosave()
    save.queue(valid.id, "unsaved work")
    expect(() => save.flush()).toThrow(/deleted in another tab/)
    expect(save.pending?.text).toBe("unsaved work")
  })
})

it("preserves both drafts when two editors save from the same revision", () => {
  const original = createNotebook({ title: "Notes", text: "base" })
  updateNotebook(original.id, { text: "tab one" }, original.revision)
  updateNotebook(original.id, { text: "tab two" }, original.revision)
  expect(
    listNotebooks()
      .map((n) => n.text)
      .sort(),
  ).toEqual(["tab one", "tab two"])
})
it("keeps independent notebooks when edits interleave", () => {
  const a = createNotebook({ title: "A", text: "A" })
  const b = createNotebook({ title: "B", text: "B" })
  updateNotebook(a.id, { text: "A edited" }, a.revision)
  updateNotebook(b.id, { text: "B edited" }, b.revision)
  expect(
    listNotebooks()
      .map((n) => n.text)
      .sort(),
  ).toEqual(["A edited", "B edited"])
})

it("keeps both conflict notebook ids stable across subsequent edits and deletion", async () => {
  const { deleteNotebook } = await import("../../lib/notebook/storage")
  const base = createNotebook({ title: "Notes", text: "base" })
  updateNotebook(base.id, { text: "first" }, base.revision)
  updateNotebook(base.id, { text: "second" }, base.revision)
  const branches = listNotebooks()
  for (const branch of branches) {
    const saved = updateNotebook(branch.id, { text: branch.text + " edited" }, branch.revision)
    expect(saved?.id).toBe(branch.id)
  }
  const main = getNotebook(base.id)!
  deleteNotebook(main.id)
  expect(getNotebook(main.id)).toBeUndefined()
  expect(listNotebooks()).toHaveLength(1)
  expect(listNotebooks()[0].id).not.toBe(main.id)
})

it("restores a deleted notebook without changing its imported id", async () => {
  const { deleteNotebook } = await import("../../lib/notebook/storage")
  const original = createNotebook({ title: "Notes", text: "work" })
  deleteNotebook(original.id)
  await addNotebooks([original])
  expect(getNotebook(original.id)?.text).toBe("work")
})

it("keeps save history bounded and frees notebook text after deletion", async () => {
  const { deleteNotebook } = await import("../../lib/notebook/storage")
  const original = createNotebook({ title: "Large", text: "x".repeat(100_000) })
  let current = original
  for (let i = 0; i < 80; i++)
    current = updateNotebook(current.id, { text: "x".repeat(100_000) + i }, current.revision)!
  const bytes = () => [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
  expect(bytes()).toBeLessThan(250_000)
  deleteNotebook(current.id)
  expect(listNotebooks()).toHaveLength(0)
  expect(bytes()).toBeLessThan(20_000)
})

it("preserves actual simultaneous saves while compacting, then keeps both branch ids stable", () => {
  const original = createNotebook({ title: "Notes", text: "base" })
  const write = localStorage.setItem
  let interleave = true
  localStorage.setItem = (key, value) => {
    if (interleave && key.includes(".revision:v2:")) {
      interleave = false
      updateNotebook(original.id, { text: "other tab" }, original.revision)
    }
    write(key, value)
  }
  updateNotebook(original.id, { text: "this tab" }, original.revision)
  expect(
    listNotebooks()
      .map((n) => n.text)
      .sort(),
  ).toEqual(["other tab", "this tab"])
  for (const branch of listNotebooks())
    expect(updateNotebook(branch.id, { text: branch.text + " edited" }, branch.revision)?.id).toBe(branch.id)
  expect(listNotebooks()).toHaveLength(2)
})
it("rescue snapshots include the pending draft before React observes the failed save", async () => {
  const { NotebookAutosave } = await import("../../lib/notebook/autosave")
  const original = createNotebook({ title: "Notes", text: "old" })
  const all = listNotebooks(),
    autosave = new NotebookAutosave()
  autosave.queue(original.id, "latest", original.revision)
  localStorage.setItem = () => {
    throw new DOMException("Full", "QuotaExceededError")
  }
  expect(() => autosave.flush()).toThrow()
  expect(autosave.snapshot(all)[0].text).toBe("latest")
})

it("preserves corrupt cyclic revision data for recovery", () => {
  const records = [
    { id: valid.id, revision: "cycle-a", parent: "cycle-b", notebook: valid },
    { id: valid.id, revision: "cycle-b", parent: "cycle-a", notebook: { ...valid, text: "other" } },
  ]
  for (const record of records)
    data.set(`${KEY}.revision:v2:${record.revision}`, JSON.stringify({ version: 2, ...record }))

  const before = [...data]
  expect(() => listNotebooks()).toThrow(/revisions.*read/i)
  expect(() => createNotebook({ title: "New", text: "new" })).toThrow()
  expect([...data]).toEqual(before)
})

it("rejects ambiguous duplicate revision identities without compacting away their text", () => {
  for (const suffix of ["first", "second"])
    data.set(
      `${KEY}.revision:v2:${suffix}`,
      JSON.stringify({
        version: 2,
        id: valid.id,
        revision: "duplicate",
        parent: null,
        notebook: { ...valid, text: suffix },
      }),
    )
  const before = [...data]
  expect(() => listNotebooks()).toThrow(/revisions.*read/i)
  expect([...data]).toEqual(before)
})

it("saving a small edit does not reread the text of unrelated immutable heads", () => {
  const notebooks = Array.from({ length: 50 }, (_, i) => createNotebook({ title: `N${i}`, text: "x".repeat(10_000) }))
  listNotebooks()
  const get = localStorage.getItem.bind(localStorage)
  let characters = 0
  localStorage.getItem = (key) => {
    const value = get(key)
    characters += value?.length ?? 0
    return value
  }
  updateNotebook(notebooks[0].id, { text: "x = 2" }, notebooks[0].revision)
  listNotebooks()
  expect(characters).toBeLessThan(20_000)
})
it("saved number grammar survives reopening in another locale", async () => {
  const { setNumberStyle } = await import("../../lib/notebook/locale")
  setNumberStyle({ locale: "en-US", decimal: "." })
  const notebook = createNotebook({ title: "N", text: "sum([1,2])" })
  try {
    setNumberStyle({ locale: "de-DE", decimal: "," })
    expect(listNotebooks().find((n) => n.id === notebook.id)?.text).toBe("sum([1;2])")
    expect(getNotebook(notebook.id)?.decimal).toBe(".")
  } finally {
    setNumberStyle({ locale: "en-US", decimal: "." })
  }
})

describe("quiet title provenance", () => {
  it("an explicit name identical to the first line survives save and reload", async () => {
    const s = await import("../../lib/notebook/storage")
    // A named import whose text has no heading: provenance is explicit.
    const nb = s.createNotebook({ title: "Lab notes", text: "Lab notes\nx = 1" })
    expect(nb.explicitTitle).toBe("Lab notes")
    // Even though the first line reads the same, the name is trusted.
    expect(s.notebookTitle("Lab notes\nx = 1", nb)).toBe("Lab notes")
    s.updateNotebook(nb.id, { text: "Lab notes\nx = 2", title: "Lab notes" })
    expect(s.getNotebook(nb.id)?.title).toBe("Lab notes")
    expect(s.listNotebooks().find((n) => n.id === nb.id)?.title).toBe("Lab notes")
    s.deleteNotebook(nb.id)
  })
  it("legacy records without provenance still clear first-line echoes", async () => {
    const s = await import("../../lib/notebook/storage")
    expect(s.notebookTitle("x = 1", { text: "x = 1", title: "x = 1" })).toBe(s.UNTITLED_NOTEBOOK)
    // The old sentinel is never an independent title either.
    expect(s.notebookTitle("x = 1", { text: "", title: "Untitled" })).toBe(s.UNTITLED_NOTEBOOK)
    expect(s.notebookTitle("x = 1", { text: "", title: s.UNTITLED_NOTEBOOK })).toBe(s.UNTITLED_NOTEBOOK)
  })
  it("a temporary heading does not overwrite the explicit fallback", async () => {
    const s = await import("../../lib/notebook/storage")
    const nb = s.createNotebook({ title: "Lab notes", text: "x = 1" })
    // While a heading exists it names the notebook…
    expect(s.notebookTitle("# Draft\nx = 1", nb)).toBe("Draft")
    // …but deleting it falls back to the chosen name, not the sentinel.
    expect(s.notebookTitle("x = 1", nb)).toBe("Lab notes")
    s.deleteNotebook(nb.id)
  })
  it("headingless blanks and heading-derived templates carry no explicit metadata", async () => {
    const s = await import("../../lib/notebook/storage")
    const blank = s.createNotebook({ title: s.UNTITLED_NOTEBOOK, text: "" })
    expect(blank.explicitTitle).toBeUndefined()
    const templ = s.createNotebook({ title: "Chem lab", text: "# Chem lab\nx = 1" })
    expect(templ.explicitTitle).toBeUndefined()
    s.deleteNotebook(blank.id)
    s.deleteNotebook(templ.id)
  })
  it("backup roundtrip preserves explicit naming provenance", async () => {
    const { backupNotebook } = await import("../../lib/notebook/backup")
    const s = await import("../../lib/notebook/storage")
    const nb = s.createNotebook({ title: "Lab notes", text: "x = 1" })
    const roundtripped = backupNotebook(JSON.parse(JSON.stringify(nb)))
    expect(roundtripped?.explicitTitle).toBe("Lab notes")
    s.deleteNotebook(nb.id)
  })
})
