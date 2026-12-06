import type { CustomFunctionDefinition, EvaluationResult } from "@/lib/calculator"
import { codeMask } from "@/lib/math/source"
import { isUnitName } from "@/lib/math/units"
import { splitAlignment, stripInlineMarks } from "./inline-format"

export type LineKind = "blank" | "heading" | "subheading" | "note" | "image" | "math"

export interface LineOutcome {
  line: number
  kind: LineKind
  result?: EvaluationResult
  error?: string
}

export interface NotebookSnapshot {
  text?: string
  notes?: ReturnType<typeof import("./symbol-notes").symbolNotes>
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  lines: LineOutcome[]
}

export function lineKind(text: string): LineKind {
  const t = text.trim()
  if (!t) return "blank"
  if (parseImageLine(t)) return "image"
  if (t.startsWith("## ")) return "subheading"
  if (t.startsWith("# ")) return "heading"
  if (t.startsWith("//")) return "note"
  // `-> centered <-` / `-> right ->` wrap a text line; wrapped math stays math.
  const alignable = t.replace(/^[-*]\s+(?=->)/u, "")
  const aligned = splitAlignment(alignable)
  if (aligned) {
    const inner = lineKind(alignable.slice(aligned.inner[0], aligned.inner[1]))
    return inner === "math" || inner === "blank" ? "math" : "note"
  }
  // `=>` explicitly asks for evaluation. Otherwise a phrase of two or
  // more words (including before a single `=`) is an unmarked note. Keep
  // conversion and natural-language math forms on the calculation path.
  if (answerArrowIndex(t) !== -1) return "math"
  if (t.includes("${")) {
    // Real interpolation outside strings/comments is a note — and so is a
    // grammatical prose lead-in to the reference (even inside quotes, like
    // They said "${range}" seconds), where the words before it are plainly prose.
    const lead = t.slice(0, t.indexOf("${"))
    const proseLead = /^(?:[-*]\s+)?(?:\p{L}[\p{L}'’-]*[.,:;!?]?\s+)+["'“‘]?\s*$/u
    if (codeMask(t).includes("${") || proseLead.test(lead)) return "note"
  }
  // Prose sentences carrying `$...$` inline math stay notes; a line that is
  // only math (even `$`-wrapped) stays on the calculation path.
  const inlineMath = findInlineMath(t)
  if (inlineMath.length) {
    let stripped = t
    for (const span of [...inlineMath].reverse())
      stripped = stripped.slice(0, span.from) + " " + stripped.slice(span.to)
    if (/\p{L}/u.test(stripped.replace(/[\s.,;:!?()'"]/g, ""))) return "note"
  }
  const bare = t.replace(/\s+\$$/u, "").replace(/^[-*]\s+(?=[\p{L}*`])/u, "")
  // **Bold**, *italic* and `code` words read as prose; their markers never
  // count as math (`2*x*3` has no emphasis — see inline-format).
  const unbulleted = stripInlineMarks(bare)
  if (unbulleted !== bare && answerArrowIndex(t) === -1 && /^[\p{L}][\p{L}'’-]*[.,:;!?]?$/u.test(unbulleted.trim()))
    return "note"
  const equal = unbulleted.indexOf("=")
  const phrase = (equal < 0 ? unbulleted.replace(/[.!?]$/u, "") : unbulleted.slice(0, equal)).trim()
  const words = phrase.toLowerCase().split(/\s+/u)
  const isNoteToken = (word: string) => /^[\p{L}][\p{L}'’-]*[,:;.!?]?$/u.test(word)
  if (
    (equal < 0 || (unbulleted[equal + 1] !== "=" && unbulleted[equal + 1] !== ">")) &&
    words.length >= 2 &&
    words.every(isNoteToken)
  ) {
    const plainWords = words.map((w) => w.replace(/[.,:;!?]+$/, ""))
    const conversion =
      plainWords.length === 3 && ["in", "to", "as"].includes(plainWords[1]) && isUnitName(plainWords[2])
    const unitExpression = plainWords.length === 2 && isUnitName(plainWords[1])
    if (!conversion && !unitExpression && !/^what\s+is\b/i.test(phrase)) return "note"
  }
  return "math"
}

/** Split prose into alternating prose / inline-math segments (currency-safe). */
export function splitInlineMath(text: string): { kind: "prose" | "math"; text: string }[] {
  const spans = findInlineMath(text)
  if (!spans.length) return text ? [{ kind: "prose", text }] : []
  const out: { kind: "prose" | "math"; text: string }[] = []
  let cursor = 0
  for (const span of spans) {
    if (span.from > cursor) out.push({ kind: "prose", text: text.slice(cursor, span.from) })
    out.push({ kind: "math", text: span.expr })
    cursor = span.to
  }
  if (cursor < text.length) out.push({ kind: "prose", text: text.slice(cursor) })
  return out
}

export interface ImageLine {
  alt: string
  /** `local:<id>`, `missing:<id>`, or an http(s) URL. */
  src: string
  kind: "local" | "missing" | "remote"
}

const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)\s*$/

/**
 * `![caption](local:abc)`, `![caption](missing:abc)`, or an https URL on its own line.
 * Anything else (javascript:, data:, relative paths) is not an image.
 */
export function parseImageLine(text: string): ImageLine | null {
  const m = text.match(IMAGE_LINE)
  if (!m) return null
  const [, alt, src] = m
  if (/^local:[\w-]+$/.test(src)) return { alt, src, kind: "local" }
  if (/^missing:[\w-]+$/.test(src)) return { alt, src, kind: "missing" }
  if (/^https:\/\//i.test(src)) {
    try {
      const url = new URL(src)
      if (url.protocol === "https:" && url.hostname && !url.username && !url.password)
        return { alt, src, kind: "remote" }
    } catch {
      /* Malformed shared text stays editable instead of crashing. */
    }
  }
  return null
}

export interface InlineMathSpan {
  from: number
  to: number
  expr: string
}

/**
 * `$...$` inline math spans in prose. Never matches currency (`$5`, `$12.50`)
 * or `${var}` interpolation: the opening `$` can't be followed by `{`, space,
 * digit, or `$`; the closing `$` can't be preceded by space or followed by a
 * digit; content can't cross a newline or another `$`.
 */
export function findInlineMath(text: string): InlineMathSpan[] {
  const spans: InlineMathSpan[] = []
  let i = 0
  while (i < text.length) {
    const open = text.indexOf("$", i)
    if (open === -1) break
    const next = text[open + 1]
    if (next === undefined || next === "{" || next === " " || next === "$" || /\d/.test(next)) {
      i = open + 1
      continue
    }
    let close = open + 1
    let found = -1
    while (close < text.length) {
      const ch = text[close]
      if (ch === "\n" || ch === "\r") break
      if (ch === "$") {
        if (text[close - 1] !== " " && !/\d/.test(text[close + 1] ?? "")) {
          found = close
          break
        }
        break
      }
      close++
    }
    if (found === -1) {
      i = open + 1
      continue
    }
    const expr = text.slice(open + 1, found)
    if (expr.trim() && !/^\d[\d.,]*$/.test(expr.trim())) {
      spans.push({ from: open, to: found + 1, expr })
      i = found + 1
    } else i = open + 1
  }
  return spans
}

/** Lines that are pictures or diagrams — drawn, never evaluated as math. */
export function isPictureLine(text: string): boolean {
  return parseImageLine(text) !== null
}

/** Locate a notebook answer marker, ignoring strings, nested expressions and comments. */
export function answerArrowIndex(text: string): number {
  let quote = ""
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === "\\") i++
      else if (ch === quote) quote = ""
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === "#" || (ch === "/" && text[i + 1] === "/")) return -1
    else if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) depth--
    else if (depth === 0 && ch === "=" && text[i + 1] === ">") return i
  }
  // `sqrt(2 =>`: a bracket left open still asks for the answer — the trailing
  // arrow is unmistakable, and the engine then explains what is missing.
  if (depth > 0 && !quote) {
    const trailing = text.match(/=>\s*$/)
    if (trailing?.index !== undefined) return trailing.index
  }
  return -1
}
