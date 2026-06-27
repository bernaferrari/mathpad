/** Export / import MathPad documents (portable JSON + text formats). */

export interface MathPadFileV1 {
  format: "mathpad"
  version: 1
  title: string
  contentHtml: string
  contentText?: string
  engine?: "native" | "starlark"
  exportedAt: string
}

export function buildMathPadFile(input: {
  title: string
  contentHtml: string
  contentText?: string
  engine?: "native" | "starlark"
}): MathPadFileV1 {
  return {
    format: "mathpad",
    version: 1,
    title: input.title,
    contentHtml: input.contentHtml,
    contentText: input.contentText,
    engine: input.engine,
    exportedAt: new Date().toISOString(),
  }
}

export function parseMathPadFile(raw: string): MathPadFileV1 | null {
  try {
    const data = JSON.parse(raw) as MathPadFileV1
    if (data?.format !== "mathpad" || data.version !== 1) return null
    if (typeof data.contentHtml !== "string") return null
    return data
  } catch {
    return null
  }
}

/** Plain text / markdown-ish: one paragraph per non-empty line. */
export function textToHtml(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  if (lines.length === 0) return "<p></p>"
  return lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")
}

export function htmlToPlainText(html: string): string {
  if (typeof document !== "undefined") {
    const d = document.createElement("div")
    d.innerHTML = html
    return d.innerText
  }
  return html
    .replace(/<\/p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function slugifyFilename(title: string) {
  const s = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  return s || "mathpad-note"
}
