import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { addNotebooks, createNotebook, getNotebook, listNotebooks, updateNotebook } from "../lib/notebook/storage"

const KEY = "mathpad.notebooks"
const valid = { id: "one", title: "Notes", text: "x = 1", updatedAt: "2026-10-01T00:00:00.000Z" }
let data: Map<string, string>
beforeEach(() => {
  data = new Map()
  vi.stubGlobal("window", {})
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("durable notebook storage", () => {
  it.each(["bad json", "null", "{}", '[null]', JSON.stringify([{ ...valid, text: 5 }]), JSON.stringify([{ ...valid, updatedAt: "not a date" }]), JSON.stringify([valid, valid])])(
    "preserves damaged library data instead of silently overwriting it: %s", (raw) => {
      data.set(KEY, raw)
      expect(() => listNotebooks()).toThrow(/saved notebooks/i)
      expect(() => createNotebook({ title: "New", text: "new" })).toThrow()
      expect(data.get(KEY)).toBe(raw)
    },
  )
  it("keeps the existing library when a write exceeds the quota", () => {
    data.set(KEY, JSON.stringify([valid]))
    localStorage.setItem = () => { throw new DOMException("Quota exceeded", "QuotaExceededError") }
    expect(() => updateNotebook(valid.id, { text: "new edits" })).toThrow(/storage.*full/i)
    expect(getNotebook(valid.id)?.text).toBe("x = 1")
  })
  it("reports blocked storage without replacing it with an empty library", () => {
    localStorage.getItem = () => { throw new DOMException("Blocked", "SecurityError") }
    expect(() => listNotebooks()).toThrow(/storage.*unavailable/i)
  })
  it("rejects conflicting imports in one atomic write", () => {
    data.set(KEY, JSON.stringify([valid]))
    expect(() => addNotebooks([{ ...valid, id: "two" }, { ...valid, text: "changed" }])).toThrow(/already exists/i)
    expect(listNotebooks()).toHaveLength(1)
    expect(getNotebook(valid.id)?.text).toBe("x = 1")
  })
})

describe("autosave recovery", () => {
  it("retains the latest draft after quota failure, then retries it successfully", async () => {
    const { NotebookAutosave } = await import("../lib/notebook/autosave")
    data.set(KEY, JSON.stringify([valid]))
    const save = new NotebookAutosave()
    save.queue(valid.id, "# Draft\nx = 9")
    const write = localStorage.setItem
    localStorage.setItem = () => { throw new DOMException("Full", "QuotaExceededError") }
    expect(() => save.flush()).toThrow()
    expect(save.pending?.text).toContain("x = 9")
    save.queue(valid.id, "# Latest draft\nx = 10")
    localStorage.setItem = write
    save.flush()
    expect(save.pending).toBeNull()
    expect(getNotebook(valid.id)?.text).toContain("x = 10")
  })
  it("retains edits when a notebook was deleted by another tab", async () => {
    const { NotebookAutosave } = await import("../lib/notebook/autosave")
    const save = new NotebookAutosave()
    save.queue(valid.id, "unsaved work")
    expect(() => save.flush()).toThrow(/deleted in another tab/)
    expect(save.pending?.text).toBe("unsaved work")
  })
})
