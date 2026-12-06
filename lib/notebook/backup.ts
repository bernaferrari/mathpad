/**
 * Backups: one file with every notebook and every image, so a student's
 * semester survives a cleared browser. Importing never overwrites: notebooks
 * already here are skipped, changed ones come in as copies.
 */
import { convertSource } from "./locale"
import { parseImageLine } from "./lines"
import { isNotebook, notebookTitle, type Notebook } from "./storage"

export interface BackupImage {
  type: string
  /** base64 */
  data: string
}

export interface BackupFile {
  app: "mathpad"
  version: 1
  exportedAt: string
  notebooks: Notebook[]
  images: Record<string, BackupImage>
  missingImages?: string[]
}

export function buildBackup(
  notebooks: Notebook[],
  images: Record<string, BackupImage>,
  now = new Date(),
  missingImages: string[] = [],
): BackupFile {
  return {
    app: "mathpad",
    version: 1,
    exportedAt: now.toISOString(),
    notebooks,
    images,
    ...(missingImages.length ? { missingImages } : {}),
  }
}

const isString = (v: unknown): v is string => typeof v === "string"
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v)
const imageId = (v: string) => /^[\w-]+$/.test(v)

/** Accept valid padded or unpadded base64; atob rejects incorrect padding. */
function isBase64(data: string) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return false
  const unpadded = data.replace(/=+$/, "")
  const remainder = unpadded.length % 4
  const padding = data.length - unpadded.length
  return (
    remainder !== 1 &&
    (padding === 0 ||
      (data.length % 4 === 0 && ((padding === 1 && remainder === 3) || (padding === 2 && remainder === 2))))
  )
}

/** Shared validation for regular and streamed backup imports. */
export function backupNotebook(value: unknown): Notebook | null {
  if (!isNotebook(value)) return null
  const folder = value.folder?.trim() || undefined
  return {
    id: value.id,
    title: value.title,
    text: value.text,
    decimal: value.decimal,
    updatedAt: new Date(value.updatedAt).toISOString(),
    ...(folder ? { folder } : {}),
    // Explicit naming provenance round-trips: an imported notebook keeps the
    // name someone chose even when its text has no heading.
    ...(typeof value.explicitTitle === "string" ? { explicitTitle: value.explicitTitle } : {}),
  }
}

const SAFE_BACKUP_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"])

export function backupImage(id: string, value: unknown): BackupImage | null {
  return imageId(id) &&
    isRecord(value) &&
    isString(value.data) &&
    isString(value.type) &&
    SAFE_BACKUP_IMAGE_TYPES.has(value.type.toLowerCase()) &&
    isBase64(value.data)
    ? { type: value.type.toLowerCase(), data: value.data }
    : null
}

export function isBackupImageId(id: string): boolean {
  return imageId(id)
}

export interface SkippedNotebooks {
  count: number
  labels: string[]
}

export function recordSkippedNotebook(report: SkippedNotebooks, value: unknown, index: number) {
  report.count++
  if (report.labels.length >= 5) return
  // A record number also identifies entries whose titles are missing or damaged.
  const title = isRecord(value) && typeof value.title === "string" && value.title.length <= 80 ? value.title.trim() : ""
  report.labels.push(title ? `#${index + 1} “${title}”` : `#${index + 1}`)
}

/** Validate a backup file; anything malformed is rejected or dropped, never trusted. */
export function parseBackup(text: string): (BackupFile & { skippedNotebooks?: SkippedNotebooks }) | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(data) || data.app !== "mathpad" || data.version !== 1 || !Array.isArray(data.notebooks)) return null
  const notebooks: Notebook[] = []
  const skippedNotebooks: SkippedNotebooks = { count: 0, labels: [] }
  for (const [index, n] of data.notebooks.entries()) {
    const notebook = backupNotebook(n)
    if (notebook) notebooks.push(notebook)
    else recordSkippedNotebook(skippedNotebooks, n, index)
  }
  const images: Record<string, BackupImage> = Object.create(null)
  const missing = new Set<string>()
  if (Array.isArray(data.missingImages))
    for (const id of data.missingImages) if (isString(id) && imageId(id)) missing.add(id)
  if (isRecord(data.images)) {
    for (const [id, img] of Object.entries(data.images)) {
      const valid = backupImage(id, img)
      if (valid) images[id] = valid
      else if (imageId(id)) missing.add(id)
    }
  }
  return {
    app: "mathpad",
    version: 1,
    exportedAt: isString(data.exportedAt) ? data.exportedAt : "",
    notebooks,
    images,
    ...(skippedNotebooks.count ? { skippedNotebooks } : {}),
    ...(missing.size ? { missingImages: [...missing] } : {}),
  }
}

export interface ImportPlan {
  add: Notebook[]
  /** Already here, unchanged. */
  skipped: number
  /** Same notebook, different text: added as a copy. */
  copies: number
}

export function sameNotebookContent(a: Notebook, b: Notebook): boolean {
  if (a.folder !== b.folder || a.explicitTitle !== b.explicitTitle) return false
  if (a.decimal === b.decimal) {
    if (a.text !== b.text) return false
  } else if (
    convertSource(a.text, a.decimal, b.decimal) !== b.text &&
    convertSource(b.text, b.decimal, a.decimal) !== a.text
  ) {
    // Older backups used the display locale. Check both directions because
    // converting a compact matrix can expand its row notation.
    return false
  }
  return a.title === b.title || notebookTitle(a.text, a) === notebookTitle(b.text, b)
}

export function planImport(existing: Notebook[], incoming: Notebook[], newId: () => string): ImportPlan {
  const byId = new Map(existing.map((n) => [n.id, n]))
  // Reserve incoming ids too: generated copy ids must not collide with a later entry.
  const reserved = new Set([...existing, ...incoming].map((n) => n.id))
  const freshId = () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const id = newId()
      if (id.trim() && !reserved.has(id)) {
        reserved.add(id)
        return id
      }
    }
    throw new Error("Couldn't give the imported notebook a unique id. Retry importing.")
  }
  const plan: ImportPlan = { add: [], skipped: 0, copies: 0 }
  for (const nb of incoming) {
    const here = byId.get(nb.id)
    if (!here) {
      plan.add.push(nb)
      byId.set(nb.id, nb)
    } else if (sameNotebookContent(here, nb) || [...byId.values()].some((saved) => sameNotebookContent(saved, nb))) {
      // A previous conflict import may already have kept this exact revision as a copy.
      plan.skipped++
    } else {
      const copy = { ...nb, id: freshId() }
      plan.add.push(copy)
      byId.set(copy.id, copy)
      plan.copies++
    }
  }
  return plan
}

/** A plain .md/.txt file becomes one notebook. */
export function notebookFromFile(fileName: string, content: string): { title: string; text: string } {
  const text = content.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\n+$/, "")
  const base =
    fileName
      .replace(/\.[^.]+$/, "")
      .replace(/[-_]+/g, " ")
      .trim() || "Imported notebook"
  return { title: base, text }
}

/** Image ids a set of notebooks refers to (`![…](local:id)`). */
export function referencedImageIds(notebooks: { text: string }[]): Set<string> {
  const ids = new Set<string>()
  for (const nb of notebooks) {
    for (const line of nb.text.split("\n")) {
      const img = parseImageLine(line)
      if (img?.kind === "local") ids.add(img.src.slice("local:".length))
    }
  }
  return ids
}

/** Missing markers retain the original ID for later backup recovery. */
export function referencedMissingImageIds(notebooks: { text: string }[]): Set<string> {
  const ids = new Set<string>()
  for (const nb of notebooks)
    for (const line of nb.text.split("\n")) {
      const img = parseImageLine(line)
      if (img?.kind === "missing") ids.add(img.src.slice("missing:".length))
    }
  return ids
}

/** "mathpad-backup-2026-10-24.json" */
export function backupFileName(now = new Date()) {
  return `mathpad-backup-${now.toISOString().slice(0, 10)}.json`
}

/** Rewrite complete local-image lines after resolving image id collisions. */
export function remapNotebookImages<T extends { text: string }>(
  notebooks: T[],
  ids: Map<string, string>,
  unavailable: Set<string> = new Set(),
): T[] {
  return notebooks.map((nb) => ({
    ...nb,
    text: nb.text
      .split("\n")
      .map((line) => {
        const image = parseImageLine(line)
        // A missing marker has no photo identity to compare: never silently bind
        // it to a different notebook's coincidentally matching image ID.
        if (!image || image.kind !== "local") return line
        const oldId = image.src.slice(6)
        const newId = ids.get(oldId)
        const replacement = newId ? `local:${newId}` : unavailable.has(oldId) ? `missing:${oldId}` : image.src
        if (replacement === image.src) return line
        const at = line.lastIndexOf(image.src)
        return line.slice(0, at) + replacement + line.slice(at + image.src.length)
      })
      .join("\n"),
  }))
}
