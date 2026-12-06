import { MAX_IMAGE_BYTES } from "../math/limits"
import { assertSafeImage, verifyImage } from "./image-validation"
import { sha256 } from "@noble/hashes/sha2.js"

/**
 * Images live in IndexedDB (localStorage holds ~5 MB; one phone photo can
 * be more). Notebooks refer to them as `![caption](local:<id>)`.
 * Photos are scaled to at most 1600 px and re-encoded, so a 4 MB camera
 * shot becomes a few hundred KB.
 */
import type { BackupImage } from "./backup"

const DB_NAME = "mathpad"
const STORE = "images"
const MAX_SIDE = 1600
const IMAGE_IO_CHUNK_SIZE = 256 * 1024

let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    let blocked = false
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => {
      const database = req.result
      if (blocked) {
        database.close()
        return
      }
      database.onversionchange = () => {
        database.close()
        dbPromise = null
      }
      resolve(database)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => {
      blocked = true
      reject(new Error("Image storage is busy in another tab. Close that tab and retry."))
    }
  }).catch((error) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode)
        const request = run(transaction.objectStore(STORE))
        // Request success precedes commit; quota failures may still abort the transaction.
        transaction.oncomplete = () => resolve(request.result)
        transaction.onabort = () =>
          reject(
            request.error ??
              transaction.error ??
              new Error("The image couldn't be saved. Retry or free browser storage."),
          )
        transaction.onerror = () => reject(request.error ?? transaction.error ?? new Error("Image storage failed"))
      }),
  )
}

interface BinaryImage {
  format: "mathpad-image-v1"
  type: string
  bytes: ArrayBuffer
}
async function binaryImage(blob: Blob): Promise<BinaryImage> {
  return { format: "mathpad-image-v1", type: blob.type, bytes: await blob.arrayBuffer() }
}
function canRetryBinary(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "name" in error &&
    (error.name === "UnknownError" || error.name === "DataCloneError" || error.name === "NotReadableError")
  )
}

/** An IndexedDB add is atomic across tabs and cannot overwrite an existing photo. */
async function addImage(id: string, blob: Blob): Promise<boolean> {
  try {
    await tx("readwrite", (store) => store.add(blob, id))
    return true
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "ConstraintError") return false
    if (canRetryBinary(error)) {
      const encoded = await binaryImage(blob)
      try {
        await tx("readwrite", (store) => store.add(encoded, id))
        return true
      } catch (retryError) {
        if (
          retryError &&
          typeof retryError === "object" &&
          "name" in retryError &&
          retryError.name === "ConstraintError"
        )
          return false
        throw retryError
      }
    }
    throw error
  }
}

export async function getImage(id: string): Promise<Blob | undefined> {
  const stored = await tx("readonly", (s) => s.get(id) as IDBRequest<Blob | BinaryImage | undefined>)
  if (stored === undefined || stored instanceof Blob) return stored
  if (stored?.format === "mathpad-image-v1" && stored.bytes instanceof ArrayBuffer && typeof stored.type === "string")
    return new Blob([stored.bytes], { type: stored.type })
  throw new Error("This saved photo couldn't be read. Restore it from a backup.")
}

export function hasImage(id: string): Promise<boolean> {
  return tx("readonly", (s) => s.count(id)).then((n) => n > 0)
}

interface ImageURL {
  users: number
  url: string | null
  promise: Promise<string | null>
}
const urls = new Map<string, ImageURL>()

/** A shared object URL leased to a widget. Release even if loading is still pending. */
export function acquireImageURL(id: string): { url: Promise<string | null>; release: () => void } {
  let entry = urls.get(id)
  if (!entry) {
    const created: ImageURL = { users: 0, url: null, promise: Promise.resolve(null) }
    created.promise = getImage(id)
      .then(async (blob) => {
        if (!blob) {
          // Missing entries must not mask a photo restored later while a widget
          // still holds the original lease.
          if (urls.get(id) === created) urls.delete(id)
          return null
        }
        if (created.users === 0) return null
        await assertSafeImage(blob)
        if (created.users === 0) return null
        created.url = URL.createObjectURL(blob)
        return created.url
      })
      .catch((error) => {
        if (urls.get(id) === created) urls.delete(id)
        throw error
      })
    urls.set(id, created)
    entry = created
  }
  entry.users++
  const held = entry
  let released = false
  return {
    url: held.promise,
    release() {
      if (released) return
      released = true
      if (--held.users > 0) return
      if (urls.get(id) === held) urls.delete(id)
      if (held.url) URL.revokeObjectURL(held.url)
    },
  }
}

function newImageId() {
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return `img-${id}`
}

async function downscale(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error("This photo couldn't be decoded. Try a different image.")
  }
  let canvas: HTMLCanvasElement
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    // A picker-provided File can lose its backing resource when WebKit clears
    // the input. Store an independent Blob rather than the transient File.
    if (scale === 1 && file.size < 400_000) return new Blob([await file.arrayBuffer()], { type: file.type })
    canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Image resizing is unavailable on this device")
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85))
  const webp = await encode("image/webp")
  if (webp && webp.type === "image/webp") return webp
  return (await encode("image/jpeg")) ?? file
}

const cancelled = () => new Error("The insertion line was removed. Choose the image again at the new location.")

async function prepareImageFile(file: Blob, stillNeeded: () => boolean): Promise<Blob> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("This image is too large (max 20 MB). Resize it before adding it.")
  if (!file.type.startsWith("image/")) throw new Error("Not an image")
  await assertSafeImage(file)
  if (!stillNeeded()) throw cancelled()
  const image = await downscale(file)
  if (!stillNeeded()) throw cancelled()
  return image
}

/** Store a picked/pasted/dropped image; returns its id for `local:<id>`. */
export async function saveImageFile(file: Blob, stillNeeded: () => boolean = () => true): Promise<string> {
  const image = await prepareImageFile(file, stillNeeded)
  for (let attempt = 0; attempt < 10; attempt++) {
    if (!stillNeeded()) throw cancelled()
    const id = newImageId()
    if (await addImage(id, image)) return id
  }
  throw new Error("Couldn't give the image a unique id. Try adding it again.")
}

/** Prepare every photo before atomically storing a multi-photo insertion. */
export async function saveImageFiles(files: Blob[], stillNeeded: () => boolean = () => true): Promise<string[]> {
  if (files.length > 10 || files.reduce((sum, file) => sum + file.size, 0) > 40_000_000)
    throw new Error("Add at most 10 photos and 40 MB at a time.")
  const prepared: Blob[] = []
  let total = 0
  for (const file of files) {
    const image = await prepareImageFile(file, stillNeeded)
    total += image.size
    if (total > 32_000_000) throw new Error("These photos are too large to add together. Add them in smaller groups.")
    prepared.push(image)
  }
  const database = await db()
  let stored: (Blob | BinaryImage)[] = prepared
  let binary = false
  for (let attempt = 0; attempt < 10; attempt++) {
    if (!stillNeeded()) throw cancelled()
    const ids = prepared.map(() => newImageId())
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE, "readwrite")
        const store = transaction.objectStore(STORE)
        const requests = ids.map((id, i) => store.add(stored[i], id))
        transaction.oncomplete = () => resolve()
        transaction.onabort = () =>
          reject(
            transaction.error ??
              requests.find((request) => request.error)?.error ??
              new Error("The images couldn't be saved. Retry or free browser storage."),
          )
      })
      return ids
    } catch (error) {
      if (!binary && canRetryBinary(error)) {
        stored = await Promise.all(prepared.map(binaryImage))
        binary = true
        continue
      }
      if (!(error && typeof error === "object" && "name" in error && error.name === "ConstraintError")) throw error
    }
  }
  throw new Error("Couldn't give the images unique ids. Try adding them again.")
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.onerror = () => reject(reader.error)
    reader.onabort = () => reject(new Error("The image couldn't be read"))
    reader.readAsDataURL(blob)
  })
}

export function base64ToBlob(data: string, type: string): Blob {
  // Decode whole Base64 groups in small pieces instead of retaining a binary
  // string the size of the photo alongside the decoded bytes.
  const normalized = /[\t\n\f\r ]/.test(data) ? data.replace(/[\t\n\f\r ]/g, "") : data
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const chunkLength = IMAGE_IO_CHUNK_SIZE // divisible by four
  for (let offset = 0; offset < normalized.length; offset += chunkLength) {
    const end = Math.min(offset + chunkLength, normalized.length)
    const part = normalized.slice(offset, end)
    if (end < normalized.length && part.includes("="))
      throw new DOMException("Invalid base64 padding", "InvalidCharacterError")
    const binary = atob(part)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    chunks.push(bytes)
  }
  return new Blob(chunks, { type })
}

/** Images for a backup (only the ids given — the ones notebooks use). */
export async function exportImages(
  ids: Iterable<string>,
  missing: string[] = [],
  unverified: string[] = [],
): Promise<Record<string, BackupImage>> {
  const out: Record<string, BackupImage> = Object.create(null)
  for (const id of ids) {
    try {
      const blob = await getImage(id)
      if (!blob) {
        missing.push(id)
        continue
      }
      if (!(await verifyImage(blob))) unverified.push(id)
      out[id] = { type: blob.type || "image/png", data: await blobToBase64(blob) }
    } catch {
      missing.push(id)
    } // Keep notebook text and other photos in the backup.
  }
  return out
}

/** Compare content without holding two full-size image buffers in memory. */
async function sameImage(first: Blob, second: Blob): Promise<boolean> {
  if (first.type !== second.type || first.size !== second.size) return false
  for (let offset = 0; offset < first.size; offset += IMAGE_IO_CHUNK_SIZE) {
    const end = Math.min(offset + IMAGE_IO_CHUNK_SIZE, first.size)
    const left = new Uint8Array(await first.slice(offset, end).arrayBuffer())
    const right = new Uint8Array(await second.slice(offset, end).arrayBuffer())
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false
  }
  return true
}

/** Match the existing content-derived ID without a full-size buffer copy. */
async function contentImageId(blob: Blob): Promise<string> {
  const hash = sha256.create()
  hash.update(new TextEncoder().encode(blob.type))
  for (let offset = 0; offset < blob.size; offset += IMAGE_IO_CHUNK_SIZE)
    hash.update(new Uint8Array(await blob.slice(offset, offset + IMAGE_IO_CHUNK_SIZE).arrayBuffer()))
  return `import-${Array.from(hash.digest(), (b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** Restore images without letting an id collision change an existing notebook's photo. */
export async function importImages(
  images: Record<string, BackupImage>,
  verify = false,
): Promise<{ added: number; ids: Map<string, string>; unverified: string[] }> {
  let added = 0
  const ids = new Map<string, string>()
  const unverified: string[] = []
  for (const [id, img] of Object.entries(images)) {
    const blob = base64ToBlob(img.data, img.type)
    if (verify && !(await verifyImage(blob))) unverified.push(id)
    // An absent requested ID may already be referenced by another notebook's
    // missing photo. Only reuse it when existing bytes establish its identity.
    const original = await getImage(id)
    if (original && (await sameImage(blob, original))) {
      ids.set(id, id)
      continue
    }
    const place = async (target: string) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (await addImage(target, blob)) return "added" as const
        const existing = await getImage(target)
        if (!existing) continue // Storage was cleared between the add and read.
        return (await sameImage(blob, existing)) ? ("same" as const) : ("conflict" as const)
      }
      throw new Error("Image storage changed while importing. Retry the import.")
    }
    // A content-derived ID is stable across repeated or concurrent imports
    // and does not bind the backup's unrelated, potentially missing ID.
    const target = await contentImageId(blob)
    const result = await place(target)
    if (result === "conflict")
      throw new Error("An imported image id conflicts with a different photo. Nothing was overwritten.")
    if (result === "added") added++
    ids.set(id, target)
  }
  return { added, ids, unverified }
}

/** Hostnames the student allowed to load this session (click-to-load). */
export const allowedImageHosts = new Set<string>()

/** Caller must hold the exclusive photo-library lock before taking its reference snapshot. */
export async function removeUnreferencedImages(keep: ReadonlySet<string>): Promise<void> {
  const database = await db()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite")
    const request = transaction.objectStore(STORE).openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      if (typeof cursor.key === "string" && !keep.has(cursor.key)) cursor.delete()
      cursor.continue()
    }
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error("Photo cleanup failed"))
    transaction.onerror = () => reject(transaction.error ?? new Error("Photo cleanup failed"))
  })
}
