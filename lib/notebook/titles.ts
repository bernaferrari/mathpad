import { fencedLines } from "./diagrams"
import { plainText } from "./inline-format"
import type { Notebook } from "./storage"

export const UNTITLED_NOTEBOOK = "Untitled notebook"

/**
 * The first real heading in a notebook — `# ` or `## ` on a nonempty line,
 * never inside a diagram fence. Index, exact marker (indent + hashes) and
 * body, or null when the notebook has none.
 */
export function firstNotebookHeading(text: string): { index: number; marker: string; body: string } | null {
  const lines = text.split("\n")
  const fenced = fencedLines(lines)
  for (let i = 0; i < lines.length; i++) {
    if (fenced.has(i)) continue
    const m = lines[i].match(/^(\s*#{1,2}\s+)(\S.*)$/)
    if (m) return { index: i, marker: m[1], body: m[2] }
  }
  return null
}

const capTitle = (name: string) => (name.length > 48 ? `${name.slice(0, 47)}…` : name)

/**
 * A notebook is named by its first heading — nothing else. A formula or a
 * comment is content, never a title.
 */
export function titleFromText(text: string): string | null {
  const heading = firstNotebookHeading(text)
  if (!heading) return null
  const name = plainText(heading.body).trim()
  return name ? capTitle(name) : null
}

/** The pre-quiet-titles algorithm, for recognizing legacy auto-generated names. */
function legacyTitleFromText(text: string): string | null {
  const first = text
    .split("\n")
    .find((l) => l.trim() !== "")
    ?.trim()
  if (!first) return null
  const name = first
    .replace(/^#{1,2}\s+/, "")
    .replace(/^\/\/\s*/, "")
    .trim()
  return name ? capTitle(name) : null
}

/**
 * Is a stored title the notebook's own, or just the echo of its first line?
 * Echoes — the old auto-generated formula titles, a title equal to the heading
 * it was drawn from, empty — are free to follow the text again; anything else
 * is a name someone chose and survives edits of the text.
 */
function independentTitle(previous?: Pick<Notebook, "text" | "title">): string | null {
  if (!previous) return null
  const title = previous.title.trim()
  if (!title || title === "Untitled" || title === UNTITLED_NOTEBOOK) return null
  // The title exactly matches what the text itself yields — never independent.
  if (titleFromText(previous.text) === title) return null
  // Legacy echo: exactly what the old first-line algorithm produced.
  if (legacyTitleFromText(previous.text) === title) return null
  return previous.title
}

/**
 * The one resolver every surface uses: the heading in the text, else a title
 * someone explicitly chose, else the untitled sentinel — never a formula.
 */
export function notebookTitle(text: string, previous?: Pick<Notebook, "text" | "title" | "explicitTitle">): string {
  return (
    titleFromText(text) ?? (previous?.explicitTitle?.trim() || null) ?? independentTitle(previous) ?? UNTITLED_NOTEBOOK
  )
}

/**
 * Rename a notebook by rewriting what names it: its first heading in place —
 * level, indent and everything around it preserved — or a new heading on top
 * when it has none (names always come from the text).
 */
export function retitleText(text: string, title: string): string {
  const name = title.trim().replace(/\s+/g, " ")
  if (!name) return text
  const lines = text.split("\n")
  const heading = firstNotebookHeading(text)
  if (heading) {
    lines[heading.index] = `${heading.marker}${name}`
    return lines.join("\n")
  }
  return text.trim() === "" ? `# ${name}\n` : `# ${name}\n${text}`
}
