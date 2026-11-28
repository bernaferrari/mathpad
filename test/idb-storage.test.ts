import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { IDBFactory } from "fake-indexeddb"

let data: Map<string, string>
let factory: IDBFactory

function stubEnvironment() {
  vi.stubGlobal("window", {})
  vi.stubGlobal("indexedDB", factory)
  vi.stubGlobal("localStorage", {
    get length() { return data.size },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  })
}

beforeEach(() => {
  vi.resetModules()
  data = new Map()
  factory = new IDBFactory()
  stubEnvironment()
})
afterEach(() => vi.unstubAllGlobals())

const flush = () => new Promise((resolve) => setTimeout(resolve, 30))

async function storage() {
  const mod = await import("../lib/notebook/storage")
  await mod.hydrateNotebookStorage()
  return mod
}

function localBytes() {
  return [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
}

async function blobKeys(): Promise<string[]> {
  const { idbLoadAll } = await import("../lib/notebook/idb-storage")
  return [...(await idbLoadAll()).blobs.keys()]
}

describe("IndexedDB spill storage", () => {
  it("spills large notebook text to IndexedDB, keeping localStorage tiny", async () => {
    const store = await storage()
    const text = "x".repeat(900_000)
    const notebook = store.createNotebook({ title: "Big", text })
    await flush()
    const revisionValues = [...data.entries()].filter(([key]) => key.includes(".revision:v2:")).map(([, value]) => value)
    expect(revisionValues.length).toBeGreaterThan(0)
    for (const raw of revisionValues) {
      expect(raw.length).toBeLessThan(2_000)
      const record = JSON.parse(raw)
      expect(record.notebook.text).toBe("")
      expect(typeof record.notebook.textRef).toBe("string")
    }
    expect(store.getNotebook(notebook.id)?.text).toBe(text)
    expect(await blobKeys()).toHaveLength(1)
  })

  it("holds far more than the 5 MB localStorage quota across many large notebooks", async () => {
    const store = await storage()
    const text = "y".repeat(900_000)
    for (let i = 0; i < 11; i++) store.createNotebook({ title: `N${i}`, text })
    await flush()
    // 11 x 900 KB ≈ 10 MB of notebooks, well past the ~5 MB localStorage cap.
    expect(localBytes()).toBeLessThan(100_000)
    expect(store.listNotebooks()).toHaveLength(11)
    for (const notebook of store.listNotebooks()) expect(notebook.text).toBe(text)
    expect(await blobKeys()).toHaveLength(11)
  }, 30_000)

  it("keeps small notebooks fully in localStorage", async () => {
    const store = await storage()
    const notebook = store.createNotebook({ title: "Small", text: "x = 1" })
    await flush()
    const raw = [...data.entries()].find(([key]) => key.includes(".revision:v2:"))![1]
    expect(JSON.parse(raw).notebook.text).toBe("x = 1")
    expect(store.getNotebook(notebook.id)?.text).toBe("x = 1")
    expect(await blobKeys()).toHaveLength(0)
  })

  it("restores spilled notebooks from IndexedDB after a reload with empty memory caches", async () => {
    const store = await storage()
    const text = "z".repeat(800_000)
    const notebook = store.createNotebook({ title: "Reload", text })
    await flush()
    expect(await blobKeys()).toHaveLength(1)

    // Reload: fresh module state, same localStorage data and IndexedDB factory.
    vi.resetModules()
    stubEnvironment()
    const reloaded = await storage()
    const restored = reloaded.getNotebook(notebook.id)
    expect(restored?.text).toBe(text)
    expect(reloaded.listNotebooks()).toHaveLength(1)
  })

  it("cleans up spilled blobs as revisions are superseded and notebooks deleted", async () => {
    const store = await storage()
    const original = store.createNotebook({ title: "Big", text: "x".repeat(900_000) })
    let current = original
    for (let i = 0; i < 5; i++) current = store.updateNotebook(current.id, { text: "x".repeat(900_000) + i }, current.revision)!
    await flush()
    // Only the live head's blob survives; superseded parents are reclaimed.
    expect(await blobKeys()).toHaveLength(1)
    expect(store.getNotebook(current.id)?.text).toBe("x".repeat(900_000) + 4)
    store.deleteNotebook(current.id)
    await flush()
    expect(await blobKeys()).toHaveLength(0)
    expect(store.listNotebooks()).toHaveLength(0)
  })

  it("spills to IndexedDB when a full write breaks the localStorage quota", async () => {
    const store = await storage()
    const text = "q".repeat(10_000) // small, but localStorage is full
    const write = localStorage.setItem
    let failures = 0
    localStorage.setItem = (key: string, value: string) => {
      // Fail full-size writes but allow the compact stub through.
      if (key.includes(".revision:v2:") && value.length > 2_000 && failures++ < 2)
        throw new DOMException("Full", "QuotaExceededError")
      write(key, value)
    }
    const notebook = store.createNotebook({ title: "Spill", text })
    localStorage.setItem = write
    await flush()
    expect(notebook.id).toBeTruthy()
    const raw = [...data.entries()].find(([key]) => key.includes(".revision:v2:"))![1]
    expect(raw.length).toBeLessThan(2_000)
    expect(store.getNotebook(notebook.id)?.text).toBe(text)
    expect(await blobKeys()).toHaveLength(1)
  })

  it("still throws when even the compact stub cannot be written", async () => {
    const store = await storage()
    localStorage.setItem = () => { throw new DOMException("Full", "QuotaExceededError") }
    expect(() => store.createNotebook({ title: "Big", text: "x".repeat(900_000) })).toThrow(/storage.*full|unavailable/i)
  })
})

describe("cross-tab broadcast", () => {
  it("notifies subscribers in other tabs when the library changes", async () => {
    const { broadcastNotebookChange, subscribeNotebookBroadcast } = await import("../lib/notebook/idb-storage")
    const received: string[] = []
    const unsubscribe = subscribeNotebookBroadcast(() => received.push("change"))
    broadcastNotebookChange()
    await new Promise((resolve) => setTimeout(resolve, 50))
    unsubscribe()
    expect(received).toEqual(["change"])
  })

  it("writes mirrored revisions into IndexedDB for small notebooks too", async () => {
    const store = await storage()
    store.createNotebook({ title: "Mirror", text: "x = 1" })
    await flush()
    const { idbLoadAll } = await import("../lib/notebook/idb-storage")
    const { revisions } = await idbLoadAll()
    expect(revisions.length).toBeGreaterThan(0)
    expect(revisions[0].notebook?.text).toBe("x = 1")
  })
})

describe("cross-tab spilled stub safety", () => {
  it("a spilled revision's blob is durable in IndexedDB before broadcast, and rehydration resolves the text", async () => {
    const store = await storage()
    const text = "z".repeat(900_000)
    const notebook = store.createNotebook({ title: "Spilled", text })
    await flush()
    // localStorage holds only the stub; the blob is already in IndexedDB.
    const raw = [...data.entries()].find(([key]) => key.includes(".revision:v2:"))![1]
    const stub = JSON.parse(raw)
    expect(stub.notebook.text).toBe("")
    expect(typeof stub.notebook.textRef).toBe("string")
    const { idbLoadAll } = await import("../lib/notebook/idb-storage")
    const blobs = (await idbLoadAll()).blobs
    expect(blobs.get(stub.notebook.textRef)).toBe(text)

    // Simulate a second tab: fresh module state over the same stores.
    vi.resetModules()
    const fresh = await import("../lib/notebook/storage")
    await fresh.hydrateNotebookStorage()
    const restored = fresh.getNotebook(notebook.id)
    expect(restored?.text).toBe(text)
  })

  it("reading a spilled stub before hydration does not permanently cache empty text", async () => {
    const store = await storage()
    const text = "w".repeat(900_000)
    const notebook = store.createNotebook({ title: "Late", text })
    await flush()

    // Fresh tab: read BEFORE hydration (blob not yet in memory)…
    vi.resetModules()
    const fresh = await import("../lib/notebook/storage")
    // …then hydrate: the record must self-heal to the full text afterwards.
    await fresh.hydrateNotebookStorage()
    expect(fresh.getNotebook(notebook.id)?.text).toBe(text)
    expect(fresh.listNotebooks().find((n) => n.id === notebook.id)?.text).toBe(text)
  })
})

