/**
 * Toolbar formatting as plain-text edits of one line. Every operation takes the
 * line's text and a selection inside it, and returns the new text and where
 * the selection lands — the editor applies it as one undoable change.
 *
 * Math lines are never rewritten by marks or alignment: wrapping `x = 5` in
 * `**` or arrows would change what it computes.
 */
import { lineKind } from "./lines"
import { inlineSpans, splitAlignment, type Align, type InlineMark } from "./inline-format"

export type { Align, InlineMark } from "./inline-format"
export type BlockType = "text" | "title" | "heading" | "note" | "bullet"

export interface LineEdit {
  text: string
  from: number
  to: number
}

export interface LineFormat {
  block: BlockType
  align: Align
  marks: Record<InlineMark, boolean>
  /** Marks and alignment apply (a text line, not math). */
  canFormat: boolean
  /** Alignment applies (a text line with words in it). */
  canAlign: boolean
}

interface Parsed {
  block: BlockType
  isMath: boolean
  /** Where the line's content starts, after indent and block prefix. */
  bodyFrom: number
  align: Align
  /** The aligned text (equals the body when left-aligned). */
  inner: [number, number]
}

const PREFIX: Record<BlockType, string> = { text: "", title: "# ", heading: "## ", note: "// ", bullet: "- " }

function parse(text: string): Parsed {
  const indent = text.length - text.trimStart().length
  const t = text.slice(indent)
  const kind = lineKind(text)
  let block: BlockType = "text"
  let prefix = 0
  if (kind === "heading") {
    block = "title"
    prefix = t.match(/^#\s+/)?.[0].length ?? 0
  } else if (kind === "subheading") {
    block = "heading"
    prefix = t.match(/^##\s+/)?.[0].length ?? 0
  } else if (kind === "note" && t.startsWith("//")) {
    block = "note"
    prefix = t.match(/^\/\/[ \t]?/)?.[0].length ?? 2
  } else if (kind === "note" && /^[-*]\s+\S/.test(t)) {
    block = "bullet"
    prefix = t.match(/^[-*]\s+/)?.[0].length ?? 0
  }
  const bodyFrom = indent + prefix
  const aligned = kind === "math" ? null : splitAlignment(text, bodyFrom)
  const end = text.trimEnd().length
  return {
    block,
    isMath: kind === "math",
    bodyFrom,
    align: aligned?.align ?? "left",
    inner: aligned ? aligned.inner : [bodyFrom, Math.max(bodyFrom, end)],
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)

/** What the toolbar shows for a selection within one line. */
export function describeLine(text: string, from: number, to: number): LineFormat {
  const p = parse(text)
  const marks: Record<InlineMark, boolean> = { bold: false, italic: false, code: false }
  if (!p.isMath) {
    const a = clamp(from, p.inner[0], p.inner[1])
    const b = clamp(to, p.inner[0], p.inner[1])
    for (const span of inlineSpans(text, p.inner[0], p.inner[1])) {
      if (span.open[1] <= a && b <= span.close[0]) marks[span.mark] = true
    }
  }
  const hasWords = p.inner[1] > p.inner[0]
  return { block: p.block, align: p.align, marks, canFormat: !p.isMath, canAlign: !p.isMath && hasWords }
}

/** Replace text[a, b) and shift a selection offset accordingly. */
function splice(text: string, a: number, b: number, insert: string) {
  const out = text.slice(0, a) + insert + text.slice(b)
  const map = (pos: number) => (pos <= a ? pos : pos >= b ? pos + insert.length - (b - a) : a + insert.length)
  return { text: out, map }
}

/**
 * Title, heading, note, bullet or plain text. Choosing a note or bullet the
 * line already is turns it back into plain text, like a list button.
 */
export function setBlock(text: string, block: BlockType, from: number, to: number): LineEdit {
  const p = parse(text)
  const target = p.block === block && (block === "note" || block === "bullet") ? "text" : block
  if (target === p.block) return { text, from, to }
  // A bullet on a calculation would read as a minus sign.
  if (target === "bullet" && p.isMath && text.trim()) return { text, from, to }
  const indent = text.length - text.trimStart().length
  const { text: out, map } = splice(text, indent, p.bodyFrom, PREFIX[target])
  const bodyFrom = indent + PREFIX[target].length
  return { text: out, from: Math.max(map(from), bodyFrom), to: Math.max(map(to), bodyFrom) }
}

/** Left, centered (`-> text <-`) or right (`-> text ->`). Text lines only. */
export function setAlign(text: string, align: Align, from: number, to: number): LineEdit {
  const p = parse(text)
  if (p.isMath || p.align === align || p.inner[1] <= p.inner[0]) return { text, from, to }
  const inner = text.slice(p.inner[0], p.inner[1])
  const wrapped = align === "left" ? inner : align === "center" ? `-> ${inner} <-` : `-> ${inner} ->`
  const out = text.slice(0, p.bodyFrom) + wrapped
  const shift = p.bodyFrom + (align === "left" ? 0 : 3) - p.inner[0]
  const max = p.bodyFrom + (align === "left" ? 0 : 3) + inner.length
  const min = p.bodyFrom + (align === "left" ? 0 : 3)
  const map = (pos: number) => (pos < p.bodyFrom ? pos : clamp(pos + shift, min, max))
  return { text: out, from: map(from), to: map(to) }
}

const MARKER: Record<InlineMark, string> = { bold: "**", italic: "*", code: "`" }
const WORD_CHAR = /[\p{L}\p{N}_'’]/u

/**
 * Bold, italic or code. Inside a span of that mark it removes the span; with
 * nothing selected it formats the word at the caret, or opens an empty pair.
 * Selections snap out to whole words — Markdown can't emphasize half a word
 * without making `2*x*3`-style math ambiguous.
 */
export function toggleMark(text: string, mark: InlineMark, from: number, to: number): LineEdit {
  const p = parse(text)
  if (p.isMath) return { text, from, to }
  const [lo, hi] = p.inner[1] > p.inner[0] ? p.inner : [p.bodyFrom, p.bodyFrom]
  let a = clamp(Math.min(from, to), lo, hi)
  let b = clamp(Math.max(from, to), lo, hi)

  const spans = inlineSpans(text, lo, hi)
  const inside = spans
    .filter((s) => s.mark === mark && s.open[1] <= a && b <= s.close[0])
    .sort((x, y) => x.close[0] - x.open[1] - (y.close[0] - y.open[1]))[0]
  if (inside) {
    const len = inside.open[1] - inside.open[0]
    const out =
      text.slice(0, inside.open[0]) + text.slice(inside.open[1], inside.close[0]) + text.slice(inside.close[1])
    const map = (pos: number) =>
      pos <= inside.open[0]
        ? pos
        : pos <= inside.open[1]
          ? inside.open[0]
          : pos <= inside.close[0]
            ? pos - len
            : pos <= inside.close[1]
              ? inside.close[0] - len
              : pos - 2 * len
    return { text: out, from: map(from), to: map(to) }
  }

  // Snap to whole words; an empty selection takes the word around the caret.
  while (a < b && /\s/.test(text[a])) a++
  while (b > a && /\s/.test(text[b - 1])) b--
  while (a > lo && WORD_CHAR.test(text[a - 1])) a--
  while (b < hi && WORD_CHAR.test(text[b])) b++

  const m = MARKER[mark]
  if (a === b) {
    const out = text.slice(0, a) + m + m + text.slice(a)
    return { text: out, from: a + m.length, to: a + m.length }
  }

  // Remove the same mark nested inside, so bolding a phrase with a bold word
  // in it doesn't leave `**a **b** c**`.
  let selected = text.slice(a, b)
  const nested = spans
    .filter((s) => s.mark === mark && s.open[0] >= a && s.close[1] <= b)
    .flatMap((s) => [s.open, s.close])
    .sort((x, y) => y[0] - x[0])
  for (const [x, y] of nested) selected = selected.slice(0, x - a) + selected.slice(y - a)
  const out = text.slice(0, a) + m + selected + m + text.slice(b)
  return { text: out, from: a + m.length, to: a + m.length + selected.length }
}

export interface TextBody {
  align: Align
  /** The words between any alignment arrows. */
  inner: [number, number]
  /** The arrows themselves, hidden when the line isn't being edited. */
  markers: [number, number][]
}

/** Layout of a text line for drawing; null for math. */
export function textBody(text: string): TextBody | null {
  const p = parse(text)
  if (p.isMath) return null
  const aligned = splitAlignment(text, p.bodyFrom)
  return { align: p.align, inner: p.inner, markers: aligned ? [aligned.open, aligned.close] : [] }
}

/** The line without its alignment arrows (Markdown has no alignment). */
export function withoutAlignment(text: string): { text: string; align: Align } {
  const body = textBody(text)
  if (!body || body.align === "left") return { text, align: "left" }
  return { text: text.slice(0, body.markers[0][0]) + text.slice(body.inner[0], body.inner[1]), align: body.align }
}
