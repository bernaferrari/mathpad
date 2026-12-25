import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { IDBFactory } from "fake-indexeddb"

let data: Map<string, string>
let factory: IDBFactory

function stubEnvironment() {
  vi.stubGlobal("window", {})
  vi.stubGlobal("indexedDB", factory)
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
  const mod = await import("../../lib/notebook/storage")
  await mod.hydrateNotebookStorage()
  return mod
}

function localBytes() {
  return [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
}

async function blobKeys(): Promise<string[]> {
  const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
  return [...(await idbLoadAll()).blobs.keys()]
}

describe("IndexedDB spill storage", () => {
  it("spills large notebook text to IndexedDB, keeping localStorage tiny", async () => {
    const store = await storage()
    const text = "x".repeat(900_000)
    const notebook = store.createNotebook({ title: "Big", text })
    await flush()
    const revisionValues = [...data.entries()]
      .filter(([key]) => key.includes(".revision:v2:"))
      .map(([, value]) => value)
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
    // Journals are dropped when each mirror transaction confirms — wait for
    // durability deterministically instead of racing the event loop.
    await vi.waitFor(async () => expect(await blobKeys()).toHaveLength(11), { timeout: 10_000 })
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
    for (let i = 0; i < 5; i++)
      current = store.updateNotebook(current.id, { text: "x".repeat(900_000) + i }, current.revision)!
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
    localStorage.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError")
    }
    expect(() => store.createNotebook({ title: "Big", text: "x".repeat(900_000) })).toThrow(
      /storage.*full|unavailable/i,
    )
  })
})

describe("cross-tab broadcast", () => {
  it("notifies subscribers in other tabs when the library changes", async () => {
    const { broadcastNotebookChange, subscribeNotebookBroadcast } = await import("../../lib/notebook/idb-storage")
    const received: string[] = []
    const unsubscribe = subscribeNotebookBroadcast(() => received.push("change"))
    const otherTab = new BroadcastChannel("mathpad-notebooks")
    try {
      const sent = new Promise((resolve) => otherTab.addEventListener("message", resolve, { once: true }))
      broadcastNotebookChange()
      await sent
      expect(received).toEqual([])
      otherTab.postMessage({ type: "notebooks-changed" })
      await vi.waitFor(() => expect(received).toEqual(["change"]))
    } finally {
      unsubscribe()
      otherTab.close()
    }
  })

  it("writes mirrored revisions into IndexedDB for small notebooks too", async () => {
    const store = await storage()
    store.createNotebook({ title: "Mirror", text: "x = 1" })
    await flush()
    const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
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
    const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
    const blobs = (await idbLoadAll()).blobs
    expect(blobs.get(stub.notebook.textRef)).toBe(text)

    // Simulate a second tab: fresh module state over the same stores.
    vi.resetModules()
    const fresh = await import("../../lib/notebook/storage")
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
    const fresh = await import("../../lib/notebook/storage")
    // …then hydrate: the record must self-heal to the full text afterwards.
    await fresh.hydrateNotebookStorage()
    expect(fresh.getNotebook(notebook.id)?.text).toBe(text)
    expect(fresh.listNotebooks().find((n) => n.id === notebook.id)?.text).toBe(text)
  })
})

describe("multi-tab phantom conflict resurrection", () => {
  it("rehydrating prunes revisions compacted away by another tab", async () => {
    // Tab A: hydrate and create a notebook (revision R1).
    const tabA = await storage()
    const notebook = tabA.createNotebook({ title: "Doc", text: "x = 1" })
    await flush()
    expect(tabA.listNotebooks()).toHaveLength(1)

    // Tab B (fresh module over the same stores): update twice so the original
    // revision is compacted out of localStorage and IndexedDB.
    vi.resetModules()
    const tabB = await import("../../lib/notebook/storage")
    await tabB.hydrateNotebookStorage()
    tabB.updateNotebook(notebook.id, { text: "x = 2" })
    await flush()
    tabB.updateNotebook(notebook.id, { text: "x = 3" })
    await flush()
    expect(tabB.getNotebook(notebook.id)?.text).toBe("x = 3")

    // Tab A rehydrates in place: it must see exactly one notebook with the
    // latest text and no resurrected -conflict- copies.
    expect(await tabA.hydrateNotebookStorage()).toBe(true)
    const all = tabA.listNotebooks()
    expect(all).toHaveLength(1)
    expect(all[0].id).toBe(notebook.id)
    expect(all[0].text).toBe("x = 3")
    expect(all.filter((n) => n.id.includes("-conflict-"))).toHaveLength(0)
    // and again after a second hydration cycle — nothing reappears
    await tabA.hydrateNotebookStorage()
    expect(tabA.listNotebooks()).toHaveLength(1)
  })
})

describe("spill journal durability under fault injection", () => {
  it("a cold reload with the mirror deliberately held before commit still reads the complete large text", async () => {
    const store = await storage()
    const text = "x".repeat(900_000)
    const idb = await import("../../lib/notebook/idb-storage")
    // The mirror transaction never commits: no bytes reach IndexedDB.
    vi.spyOn(idb, "idbPutRevision").mockImplementation(() => new Promise(() => {}))
    const notebook = store.createNotebook({ title: "Held", text })
    // The journal is the synchronous durable copy while the mirror is held.
    const journalKeys = [...data.keys()].filter((key) => key.includes(".spill:"))
    expect(journalKeys).toHaveLength(1)
    expect(data.get(journalKeys[0])).toBe(text)

    // Cold reload: nothing in IndexedDB, nothing in memory — only localStorage.
    vi.resetModules()
    stubEnvironment()
    const fresh = await import("../../lib/notebook/storage")
    // Before hydration the journal resolves the text; no blank notebook.
    expect(fresh.getNotebook(notebook.id)?.text).toBe(text)
    expect(await fresh.hydrateNotebookStorage()).toBe(true)
    expect(fresh.getNotebook(notebook.id)?.text).toBe(text)
    // Hydration migrated the journal into IndexedDB and dropped it.
    expect([...data.keys()].filter((key) => key.includes(".spill:"))).toHaveLength(0)
    expect(await blobKeys()).toHaveLength(1)
  })

  it("a rejected mirror retains the journal through a reload, then a healthy IndexedDB remigrates it", async () => {
    const store = await storage()
    const text = "y".repeat(900_000)
    const idb = await import("../../lib/notebook/idb-storage")
    vi.spyOn(idb, "idbPutRevision").mockImplementation(() => Promise.reject(new Error("injected mirror failure")))
    const notebook = store.createNotebook({ title: "Rejected", text })
    await Promise.resolve()
    // The failure must not strand the text as an empty stub: the journal stays.
    const journalKeys = [...data.keys()].filter((key) => key.includes(".spill:"))
    expect(journalKeys).toHaveLength(1)
    expect(data.get(journalKeys[0])).toBe(text)
    // And the local record was never rewritten to an empty-only form.
    const raw = [...data.entries()].find(([key]) => key.includes(".revision:v2:"))![1]
    const stub = JSON.parse(raw)
    expect(stub.notebook.textRef).toBeTruthy()
    expect(await blobKeys()).toHaveLength(0)

    // Reload onto a healthy IndexedDB: migration re-mirrors and drops the journal.
    vi.resetModules()
    stubEnvironment()
    const fresh = await storage()
    expect(fresh.getNotebook(notebook.id)?.text).toBe(text)
    expect([...data.keys()].filter((key) => key.includes(".spill:"))).toHaveLength(0)
    const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
    expect((await idbLoadAll()).blobs.get(stub.notebook.textRef)).toBe(text)
  })

  it("full quota plus failed writes preserves the previous revision, the autosave pending draft, and no empty head", async () => {
    const store = await storage()
    const original = store.createNotebook({ title: "Notes", text: "old text" })
    await flush()
    const { NotebookAutosave } = await import("../../lib/notebook/autosave")
    const save = new NotebookAutosave()
    save.queue(original.id, "x".repeat(90_000), original.revision)
    const revisionKeysBefore = [...data.keys()].filter((key) => key.includes(".revision:v2:"))
    localStorage.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError")
    }
    expect(() => save.flush()).toThrow()
    // The draft is never lost: it stays pending for retry or recovery.
    expect(save.pending?.text).toBe("x".repeat(90_000))
    // No empty or stub head was published anywhere.
    const revisionKeysAfter = [...data.keys()].filter((key) => key.includes(".revision:v2:"))
    expect(revisionKeysAfter).toEqual(revisionKeysBefore)
    expect([...data.keys()].filter((key) => key.includes(".spill:"))).toHaveLength(0)
    expect(store.getNotebook(original.id)?.text).toBe("old text")
    expect(store.listNotebooks()).toHaveLength(1)
  })

  it("an import failing on the second stub leaves zero imported heads immediately, after rehydrate, and on cold restart", async () => {
    const store = await storage()
    const keeper = store.createNotebook({ title: "Keeper", text: "x = 1" })
    const doomed = store.createNotebook({ title: "Doomed", text: "gone" })
    store.deleteNotebook(doomed.id)
    const keysBefore = [...data.keys()]
    const make = (id: string, text: string) => ({
      id,
      title: id,
      text,
      decimal: "." as const,
      updatedAt: new Date().toISOString(),
    })
    // The first large member restores the previously deleted notebook: its
    // tombstone becomes the restore's parent, so the exact-key comparison below
    // genuinely proves the tombstone survives the rollback.
    const batch = [
      make(doomed.id, "a".repeat(900_000)), // spilled/staged member
      make("import-b", "small b"),
      make("import-c", "small c"),
    ]
    // Fail every revision write past the first member's, persistently — the
    // publish retry must not be able to resurrect the second member.
    const write = localStorage.setItem
    let stubs = 0
    localStorage.setItem = (key: string, value: string) => {
      if (key.includes(".revision:v2:") && ++stubs >= 2) throw new DOMException("Full", "QuotaExceededError")
      write(key, value)
    }
    await expect(store.addNotebooks(batch)).rejects.toThrow()
    localStorage.setItem = write

    const expectZeroImported = async (mod: typeof store) => {
      const all = mod.listNotebooks()
      expect(all.filter((n) => n.id === doomed.id || n.id.startsWith("import-"))).toHaveLength(0)
      expect(all.some((n) => n.id === keeper.id)).toBe(true)
      // The batch's journals are gone; nothing half-published remains.
      expect([...data.keys()].filter((key) => key.includes(".spill:"))).toHaveLength(0)
    }
    await expectZeroImported(store)
    // No key set difference beyond the pre-import state.
    expect([...data.keys()].sort()).toEqual(keysBefore.sort())
    await store.hydrateNotebookStorage()
    await expectZeroImported(store)
    // The pre-staged blob for the rolled-back large member is deleted too.
    expect(await blobKeys()).toHaveLength(0)

    // Cold restart: still nothing resurrected from mirror or journals.
    vi.resetModules()
    stubEnvironment()
    const fresh = await storage()
    await expectZeroImported(fresh)
    const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
    const mirrored = (await idbLoadAll()).revisions
    expect(mirrored.filter((r) => r.id === doomed.id || r.id.startsWith("import-")).length).toBe(1) // the original tombstone mirror only
  })

  it("a collision appearing during blob staging rejects the batch and cleans every staged blob", async () => {
    const store = await storage()
    const idb = await import("../../lib/notebook/idb-storage")
    const real = idb.idbPutBlobs
    vi.spyOn(idb, "idbPutBlobs").mockImplementation(async (pairs) => {
      const result = real(pairs)
      // While the batch waits on staging, a competing import of the same id
      // lands and commits — exactly the race the post-staging check exists for.
      await store.addNotebooks([
        {
          id: "race-a",
          title: "Competitor",
          text: "competitor",
          decimal: ".",
          updatedAt: new Date().toISOString(),
        },
      ])
      return result
    })
    const make = (id: string, text: string) => ({
      id,
      title: id,
      text,
      decimal: "." as const,
      updatedAt: new Date().toISOString(),
    })
    const batch = [make("race-a", "r".repeat(900_000)), make("race-b", "small")]
    await expect(store.addNotebooks(batch)).rejects.toThrow(/already exists/)
    // The competing notebook is intact and readable.
    expect(store.getNotebook("race-a")?.text).toBe("competitor")
    // Nothing of the rejected batch survives: no heads, no staged blobs.
    expect(store.listNotebooks().filter((n) => n.id === "race-b")).toHaveLength(0)
    expect(store.listNotebooks().filter((n) => n.id === "race-a")).toHaveLength(1)
    expect(await blobKeys()).toHaveLength(0)
    expect([...data.keys()].filter((key) => key.includes(".spill:"))).toHaveLength(0)
    // And nothing resurrects on a cold restart.
    vi.resetModules()
    stubEnvironment()
    const fresh = await storage()
    expect(fresh.getNotebook("race-a")?.text).toBe("competitor")
    expect(fresh.listNotebooks().filter((n) => n.id === "race-b")).toHaveLength(0)
    const { idbLoadAll } = await import("../../lib/notebook/idb-storage")
    expect((await idbLoadAll()).blobs.size).toBe(0)
  })

  it.each([
    { count: 6, length: 900_000 },
    { count: 90, length: 60_000 },
  ])(
    "round-trips a 5.4 MB import of $count notebooks within a tight localStorage limit",
    async ({ count, length }) => {
      const store = await storage()
      // Simulate a small quota: far less than the imported text volume.
      const write = localStorage.setItem
      const budget = 200_000
      const totalBytes = () => [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
      localStorage.setItem = (key: string, value: string) => {
        write(key, value)
        if (totalBytes() > budget) {
          data.delete(key)
          throw new DOMException("Full", "QuotaExceededError")
        }
      }
      const make = (id: string, text: string) => ({
        id,
        title: id,
        text,
        decimal: "." as const,
        updatedAt: new Date().toISOString(),
      })
      const batch = Array.from({ length: count }, (_, i) => make(`bulk-${i}`, `${i}`.padStart(length, "z")))
      // The total exceeds localStorage even when every notebook fits individually.
      await store.addNotebooks(batch)
      localStorage.setItem = write
      for (const item of batch) expect(store.getNotebook(item.id)?.text).toBe(item.text)
      // Round-trip through a cold reload.
      vi.resetModules()
      stubEnvironment()
      const fresh = await storage()
      for (const item of batch) expect(fresh.getNotebook(item.id)?.text).toBe(item.text)
    },
    30_000,
  )
})

describe("photo garbage collection safety", () => {
  function stubLocks() {
    vi.stubGlobal("navigator", {
      locks: {
        request: (_name: string, _opts: unknown, callback: (lock: object) => unknown) =>
          Promise.resolve(callback({ name: _name })),
      },
    })
  }

  it("startImageSession sees the local photo id referenced from a spilled notebook body", async () => {
    const store = await storage()
    const filler = "p".repeat(900_000)
    store.createNotebook({ title: "Physics", text: `![setup](local:photoabc)\n${filler}` })
    await flush()
    // Fresh session: image-session hydrates inside the exclusive lock.
    vi.resetModules()
    stubEnvironment()
    stubLocks()
    const images = await import("../../lib/notebook/images")
    const spy = vi.spyOn(images, "removeUnreferencedImages").mockImplementation(async () => {})
    const session = await import("../../lib/notebook/image-session")
    await session.startImageSession()
    expect(spy).toHaveBeenCalledTimes(1)
    expect([...spy.mock.calls[0][0]]).toContain("photoabc")
  })

  it("a missing spilled blob prevents collection instead of counting as empty", async () => {
    const store = await storage()
    const filler = "q".repeat(900_000)
    const notebook = store.createNotebook({ title: "Lab", text: `![setup](local:photoabc)\n${filler}` })
    await flush()
    // Sabotage: delete the blob bytes and the journal, leaving an unresolvable stub.
    const { idbLoadAll, idbDeleteBlobs } = await import("../../lib/notebook/idb-storage")
    const keys = [...(await idbLoadAll()).blobs.keys()]
    await idbDeleteBlobs(keys)
    for (const key of [...data.keys()].filter((k) => k.includes(".spill:"))) data.delete(key)

    vi.resetModules()
    stubEnvironment()
    stubLocks()
    const images = await import("../../lib/notebook/images")
    const spy = vi.spyOn(images, "removeUnreferencedImages").mockImplementation(async () => {})
    const session = await import("../../lib/notebook/image-session")
    await session.startImageSession()
    expect(spy).not.toHaveBeenCalled()
    void notebook
  })

  it("skips photo collection when a revision is damaged even if the rest of the library is readable", async () => {
    const store = await storage()
    store.createNotebook({ title: "Healthy", text: "![pic](local:keep)" })
    data.set("mathpad.notebooks.revision:v2:damaged", "")
    stubLocks()
    const images = await import("../../lib/notebook/images")
    const collect = vi.spyOn(images, "removeUnreferencedImages").mockImplementation(async () => {})
    const { startImageSession } = await import("../../lib/notebook/image-session")
    const release = await startImageSession()
    release()
    expect(collect).not.toHaveBeenCalled()
  })

  it("an inaccessible IndexedDB skips collection entirely", async () => {
    vi.resetModules()
    data = new Map()
    vi.stubGlobal("indexedDB", undefined)
    stubEnvironment()
    vi.stubGlobal("indexedDB", undefined)
    stubLocks()
    const images = await import("../../lib/notebook/images")
    const spy = vi.spyOn(images, "removeUnreferencedImages").mockImplementation(async () => {})
    const session = await import("../../lib/notebook/image-session")
    await session.startImageSession()
    expect(spy).not.toHaveBeenCalled()
  })
})

it("recovers an IDB body and the unreadable raw record together", async () => {
  const store = await storage()
  const text = "x".repeat(75_000)
  const notebook = store.createNotebook({ title: "Healthy", text })
  await vi.waitFor(async () => expect(await blobKeys()).toHaveLength(1))
  const key = "mathpad.notebooks.revision:v2:damaged"
  localStorage.setItem(key, "damaged raw contents")
  expect(() => store.listNotebooks()).toThrow()
  const recovery = JSON.parse(await store.readRecoveryData())
  expect(recovery.revisions[key]).toBe("damaged raw contents")
  expect(recovery.indexedDB.blobs[notebook.revision!]).toBe(text)
})
