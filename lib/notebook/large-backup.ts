import { JSONParser, TokenType } from "@streamparser/json"
import { MAX_IMPORT_BYTES, MAX_NOTEBOOK_CHARACTERS } from "../math/limits"
import {
  backupImage,
  backupNotebook,
  recordSkippedNotebook,
  isBackupImageId,
  referencedImageIds,
  type BackupImage,
  type SkippedNotebooks,
} from "./backup"
import { exportImages } from "./images"
import type { Notebook } from "./storage"

const CHUNK_BYTES = 256 * 1024
const MAX_ITEMS = 10_000
// Restoring batches stages notebook bodies in memory before publishing them.
const MAX_BACKUP_NOTEBOOK_CHARACTERS = 128 * 1024 * 1024

function checkNotebookSize(notebook: Notebook, total: number): number {
  const next = total + notebook.text.length + notebook.title.length + notebook.id.length
  if (notebook.text.length > MAX_NOTEBOOK_CHARACTERS || next > MAX_BACKUP_NOTEBOOK_CHARACTERS)
    throw new Error("The backup's notebooks are too large to store in one file safely")
  return next
}

/** Build the existing JSON format a photo at a time, without one giant JSON string. */
export async function backupBlob(
  notebooks: Notebook[],
  ids: Iterable<string>,
  missing: string[],
  now = new Date(),
  unverified: string[] = [],
): Promise<Blob> {
  if (notebooks.length > MAX_ITEMS) throw new Error("The backup has too many notebooks")
  notebooks.reduce((total, notebook) => checkNotebookSize(notebook, total), 0)
  const parts: BlobPart[] = [
    `{"app":"mathpad","version":1,"exportedAt":${JSON.stringify(now.toISOString())},"notebooks":[`,
  ]
  notebooks.forEach((notebook, index) => {
    const record = new Blob([`${index === 0 ? "" : ","}${JSON.stringify(notebook)}`])
    if (record.size > MAX_IMPORT_BYTES - 1024) throw new Error("A notebook entry is too large to back up safely")
    parts.push(record)
  })
  parts.push('],"images":{')
  let imageCount = 0
  for (const id of new Set(ids)) {
    const images = await exportImages([id], missing, unverified)
    const image = images[id]
    if (!image) continue
    const record = new Blob([`${imageCount ? "," : ""}${JSON.stringify(id)}:${JSON.stringify(image)}`])
    if (id.length > 512 || record.size > MAX_IMPORT_BYTES - 1024) {
      missing.push(id)
      continue
    }
    if (++imageCount > MAX_ITEMS) throw new Error("The backup has too many images")
    parts.push(record)
  }
  const missingIds = [...new Set(missing)]
  if (missingIds.length > MAX_ITEMS || missingIds.some((id) => id.length > 512))
    throw new Error("The backup has too many or invalid missing image IDs")
  parts.push(`}${missingIds.length ? `,"missingImages":${JSON.stringify(missingIds)}` : ""}}`)
  return new Blob(parts, { type: "application/json" })
}

interface StreamedBackup {
  skippedNotebooks?: SkippedNotebooks
  notebooks: Notebook[]
  missingImages: string[]
}
type ImageVisitor = (id: string, image: BackupImage) => Promise<void>

/**
 * Parse one record at a time. First validate the entire file without writes;
 * only the second pass restores images, so truncated/foreign files do not alter storage.
 */
export async function streamBackup(
  file: Blob,
  visitImage: ImageVisitor,
  maxRecordBytes = MAX_IMPORT_BYTES,
  referencedOnly = false,
): Promise<StreamedBackup> {
  const first = await scan(file, undefined, maxRecordBytes)
  const referenced = referencedOnly ? referencedImageIds(first.notebooks) : null
  await scan(
    file,
    (id, image) => (referenced && !referenced.has(id) ? Promise.resolve() : visitImage(id, image)),
    maxRecordBytes,
  )
  return first
}

async function scan(file: Blob, visitImage: ImageVisitor | undefined, maxRecordBytes: number): Promise<StreamedBackup> {
  const parser = new JSONParser({
    paths: ["$.app", "$.version", "$.notebooks.*", "$.images.*", "$.missingImages.*"],
    keepStack: false,
    stringBufferSize: 64 * 1024,
  })
  const notebooks: Notebook[] = [],
    missing = new Set<string>(),
    seenImages = new Set<string>()
  const skippedNotebooks: SkippedNotebooks = { count: 0, labels: [] }
  const topLevelKeys = new Set<string>()
  const pending: { id: string; image: BackupImage }[] = []
  let app: unknown,
    version: unknown,
    notebooksArray = false,
    depth = 0,
    rootKey = "",
    property = false,
    valueDue = false
  let lastTokenOffset = 0,
    lastValueOffset = 0,
    notebookBytes = 0,
    notebookCount = 0
  parser.onToken = ({ token, value, offset }) => {
    lastTokenOffset = offset
    if (offset - lastValueOffset > maxRecordBytes) throw new Error("A backup entry is too large to import safely")
    if (depth === 0 && token !== TokenType.LEFT_BRACE) throw new Error("This isn't a MathPad backup")
    if (depth === 1) {
      if (property && token === TokenType.STRING) {
        rootKey = String(value)
        if (topLevelKeys.has(rootKey)) throw new Error("The backup has duplicate fields")
        topLevelKeys.add(rootKey)
        property = false
      } else if (token === TokenType.COLON) valueDue = true
      else if (valueDue) {
        if (rootKey === "notebooks") notebooksArray = token === TokenType.LEFT_BRACKET
        valueDue = false
      } else if (token === TokenType.COMMA) property = true
    }
    if (token === TokenType.LEFT_BRACE || token === TokenType.LEFT_BRACKET) {
      depth++
      if (depth > 64) throw new Error("The backup is too deeply nested")
      if (depth === 1) property = true
    } else if (token === TokenType.RIGHT_BRACE || token === TokenType.RIGHT_BRACKET) depth--
  }
  parser.onValue = ({ key, value, stack, parent }) => {
    lastValueOffset = lastTokenOffset
    if (stack.length === 1) {
      if (key === "app") app = value
      if (key === "version") version = value
      return
    }
    if (stack.length !== 2) return
    const section = stack[1].key
    if (section === "notebooks") {
      if (!Array.isArray(parent)) throw new Error("The backup's notebook list is invalid")
      if (++notebookCount > MAX_ITEMS) throw new Error("The backup has too many notebooks")
      const notebook = backupNotebook(value)
      if (notebook) {
        notebookBytes = checkNotebookSize(notebook, notebookBytes)
        if (!visitImage) notebooks.push(notebook)
      } else if (!visitImage) recordSkippedNotebook(skippedNotebooks, value, notebookCount - 1)
    } else if (section === "images" && typeof key === "string") {
      if (!parent || Array.isArray(parent)) return
      if (key.length > 512 || seenImages.size >= MAX_ITEMS || seenImages.has(key))
        throw new Error("The backup has too many, too long, or duplicate image ids")
      seenImages.add(key)
      const image = backupImage(key, value)
      if (image && visitImage) pending.push({ id: key, image })
      else if (!image && isBackupImageId(key)) missing.add(key)
    } else if (
      section === "missingImages" &&
      typeof value === "string" &&
      value.length <= 512 &&
      isBackupImageId(value)
    ) {
      if (missing.size >= MAX_ITEMS) throw new Error("The backup has too many missing image ids")
      missing.add(value)
    }
  }
  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    const bytes = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer())
    parser.write(bytes)
    if (offset + bytes.length - lastValueOffset > maxRecordBytes)
      throw new Error("A backup entry is too large to import safely")
    for (const item of pending.splice(0)) await visitImage!(item.id, item.image)
  }
  if (!parser.isEnded) parser.end()
  if (app !== "mathpad" || version !== 1 || !notebooksArray) throw new Error("This isn't a valid MathPad backup")
  return { notebooks, missingImages: [...missing], ...(skippedNotebooks.count ? { skippedNotebooks } : {}) }
}
