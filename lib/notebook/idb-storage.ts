/**
 * Notebook overflow storage in IndexedDB. localStorage holds ~5 MB and every
 * revision is mirrored there for synchronous reads, but large notebook texts
 * spill into the "blobs" store here, keyed by revision. A separate database
 * from the images DB ("mathpad") so version upgrades never block each other.
 */
import type { Notebook } from "./storage"

const DB_NAME = "mathpad-notebooks"
const DB_VERSION = 1
const REVISIONS = "revisions"
const BLOBS = "blobs"
const CHANNEL = "mathpad-notebooks"

export interface StoredRevisionRecord {
  version: 2
  id: string
  parent: string | null
  revision: string
  notebook: (Notebook & { textRef?: string }) | null
}

export function isIdbAvailable(): boolean {
  return typeof indexedDB !== "undefined"
}

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(REVISIONS)
      req.result.createObjectStore(BLOBS)
    }
    req.onsuccess = () => {
      const database = req.result
      database.onversionchange = () => {
        database.close()
        dbPromise = null
      }
      resolve(database)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error("Notebook storage is busy in another tab."))
  }).catch((error) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

function tx<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  return db().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(stores, mode)
        let request: IDBRequest<T>
        try {
          request = run(transaction)
        } catch (error) {
          // A failure to even queue the requests must not leave an open transaction.
          try {
            transaction.abort()
          } catch {
            /* Already finished. */
          }
          reject(error)
          return
        }
        transaction.oncomplete = () => resolve(request.result)
        // On abort the request may still be pending, when reading its error throws
        // InvalidStateError — the transaction carries the real one. A request error
        // that is not prevented always aborts the transaction, so onabort covers it.
        transaction.onabort = () => reject(transaction.error ?? new Error("Notebook storage write failed"))
      }),
  )
}

export async function idbLoadAll(): Promise<{ revisions: StoredRevisionRecord[]; blobs: Map<string, string> }> {
  const database = await db()
  const rows = await new Promise<{ revisions: StoredRevisionRecord[]; blobs: Map<string, string> }>(
    (resolve, reject) => {
      const transaction = database.transaction([REVISIONS, BLOBS], "readonly")
      const revisionsReq = transaction.objectStore(REVISIONS).getAll()
      const blobKeysReq = transaction.objectStore(BLOBS).getAllKeys()
      const blobValuesReq = transaction.objectStore(BLOBS).getAll()
      transaction.oncomplete = () => {
        const blobs = new Map<string, string>()
        blobKeysReq.result.forEach((key, index) => {
          if (typeof key === "string" && typeof blobValuesReq.result[index] === "string")
            blobs.set(key, blobValuesReq.result[index] as string)
        })
        resolve({ revisions: (revisionsReq.result ?? []) as StoredRevisionRecord[], blobs })
      }
      transaction.onabort = () => reject(transaction.error ?? new Error("Notebook storage read failed"))
      transaction.onerror = () => reject(transaction.error ?? new Error("Notebook storage read failed"))
    },
  )
  return rows
}

export function idbPutRevision(record: StoredRevisionRecord, blobText?: string): Promise<void> {
  const blobKey = record.notebook?.textRef
  return tx([REVISIONS, BLOBS], "readwrite", (transaction) => {
    if (blobKey && blobText !== undefined) transaction.objectStore(BLOBS).put(blobText, blobKey)
    return transaction.objectStore(REVISIONS).put(record, record.revision)
  }).then(() => undefined)
}

export function idbDeleteRevision(revision: string, blobKey?: string): Promise<void> {
  return tx([REVISIONS, BLOBS], "readwrite", (transaction) => {
    transaction.objectStore(REVISIONS).delete(revision)
    if (blobKey) transaction.objectStore(BLOBS).delete(blobKey)
    // Blobs are keyed by their revision, so both are usually the same key.
    transaction.objectStore(BLOBS).delete(revision)
    return transaction.objectStore(REVISIONS).count()
  }).then(() => undefined)
}

/** Stage blob bytes ahead of their revision records (batch imports), atomically. */
export function idbPutBlobs(pairs: [string, string][]): Promise<void> {
  return tx([BLOBS], "readwrite", (transaction) => {
    const store = transaction.objectStore(BLOBS)
    for (const [key, text] of pairs) store.put(text, key)
    return store.count()
  }).then(() => undefined)
}

/** Remove specific blob keys only — never a global sweep, which could delete another tab's unseen blob. */
export function idbDeleteBlobs(keys: string[]): Promise<void> {
  if (!keys.length) return Promise.resolve()
  return tx([BLOBS], "readwrite", (transaction) => {
    const store = transaction.objectStore(BLOBS)
    for (const key of keys) store.delete(key)
    return store.count()
  }).then(() => undefined)
}

let broadcastChannel: BroadcastChannel | null = null

function channel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null
  broadcastChannel ??= new BroadcastChannel(CHANNEL)
  return broadcastChannel
}

/** Notify other tabs that the notebook library changed in IndexedDB. */
export function broadcastNotebookChange(): void {
  try {
    channel()?.postMessage({ type: "notebooks-changed" })
  } catch {
    /* Broadcast is best-effort. */
  }
}

/** Cross-tab notification for IndexedDB writes, which raise no storage event. */
export function subscribeNotebookBroadcast(onMessage: () => void): () => void {
  // A BroadcastChannel never receives messages sent through that same object.
  // Share it with the writer to avoid hydrating this tab's own saves.
  const listener = channel()
  listener?.addEventListener("message", onMessage)
  return () => listener?.removeEventListener("message", onMessage)
}

/** Ask the browser not to evict storage; best-effort and never fatal. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.persist === "function")
      await navigator.storage.persist()
  } catch {
    /* Persistence is a hint, not a requirement. */
  }
}

/** Test hook: drop the cached database connection. */
export function resetIdbConnectionForTests(): void {
  dbPromise = null
  broadcastChannel = null
}
