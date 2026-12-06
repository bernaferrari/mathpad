/**
 * Plain-text formatting that text lines carry in their source — the notebook
 * stays a list of plain lines, and these are the only rich-text conventions:
 *
 *   **bold**   *italic*   `code`        (inline, Markdown)
 *   -> centered <-        -> right ->   (whole line, after any `#`, `//`, `- `)
 *
 * Emphasis follows a strict word-boundary rule: an opening `*` can't follow a
 * letter or digit and a closing one can't precede one. So `2*x*3` and `a*b`
 * stay multiplication, never italics.
 */

export type Align = "left" | "center" | "right"
export type InlineMark = "bold" | "italic" | "code"

export interface AlignSplit {
  align: Exclude<Align, "left">
  /** Absolute ranges of the opening `-> ` and closing ` <-`/` ->` markers. */
  open: [number, number]
  close: [number, number]
  /** Absolute range of the aligned text between the markers. */
  inner: [number, number]
}

const ALIGN_RE = /^->[ \t]*(\S(?:.*\S)?)[ \t]*(<-|->)[ \t]*$/

/** `-> text <-` (center) or `-> text ->` (right), starting at `from`. */
export function splitAlignment(text: string, from = 0): AlignSplit | null {
  const rest = text.slice(from)
  const m = rest.match(ALIGN_RE)
  if (!m) return null
  const innerFrom = from + rest.indexOf(m[1], 2)
  const innerTo = innerFrom + m[1].length
  return {
    align: m[2] === "<-" ? "center" : "right",
    open: [from, innerFrom],
    close: [innerTo, text.length],
    inner: [innerFrom, innerTo],
  }
}

export interface InlineSpan {
  mark: InlineMark
  /** Absolute marker ranges; the content is open[1]..close[0]. */
  open: [number, number]
  close: [number, number]
}

const WORD = /[\p{L}\p{N}_]/u
const isWord = (ch: string | undefined) => ch !== undefined && WORD.test(ch)
const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch)

interface Run {
  start: number
  length: number
  left: number
  right: number
  canOpen: boolean
  canClose: boolean
}

/**
 * Emphasis and code spans within text[from, to). A CommonMark-lite delimiter
 * pass: `***x***` is bold and italic, `*a **b** c*` nests, unmatched stars
 * stay literal. Characters outside [from, to) count as boundaries.
 */
export function inlineSpans(text: string, from = 0, to = text.length): InlineSpan[] {
  const spans: InlineSpan[] = []
  const at = (i: number) => (i < from || i >= to ? undefined : text[i])

  // Code first: nothing inside backticks is emphasis.
  const code: [number, number][] = []
  for (let i = from; i < to; i++) {
    if (text[i] !== "`") continue
    const close = text.indexOf("`", i + 1)
    if (close === -1 || close >= to) break
    if (close > i + 1) {
      spans.push({ mark: "code", open: [i, i + 1], close: [close, close + 1] })
      code.push([i, close + 1])
    }
    i = close
  }
  const inCode = (i: number) => code.some(([a, b]) => i >= a && i < b)

  const runs: Run[] = []
  for (let i = from; i < to; i++) {
    if (text[i] !== "*" || inCode(i)) continue
    let j = i
    while (j < to && text[j] === "*" && !inCode(j)) j++
    const before = at(i - 1)
    const after = at(j)
    runs.push({
      start: i,
      length: j - i,
      left: j - i,
      right: j - i,
      canOpen: !isSpace(after) && !isWord(before),
      canClose: !isSpace(before) && !isWord(after),
    })
    i = j - 1
  }

  const openers: Run[] = []
  for (const run of runs) {
    if (run.canClose) {
      for (let k = openers.length - 1; k >= 0 && run.left > 0; k--) {
        const opener = openers[k]
        while (opener.right > 0 && run.left > 0) {
          const use = opener.right >= 2 && run.left >= 2 ? 2 : 1
          const openEnd = opener.start + opener.right
          const closeStart = run.start + (run.length - run.left)
          spans.push({
            mark: use === 2 ? "bold" : "italic",
            open: [openEnd - use, openEnd],
            close: [closeStart, closeStart + use],
          })
          opener.right -= use
          run.left -= use
        }
        if (opener.right === 0) {
          // Openers inside the matched pair can no longer match anything.
          openers.length = k
        } else {
          openers.length = k + 1
        }
      }
    }
    if (run.canOpen && run.left > 0) {
      // What is left of a run that closed something opens from its right end.
      openers.push({ ...run, start: run.start + (run.length - run.left), length: run.left, right: run.left })
    }
  }
  return spans.sort((a, b) => a.open[0] - b.open[0] || b.close[1] - a.close[1])
}

/** Every marker character range — alignment arrows and emphasis/code delimiters. */
function markerRanges(text: string, from = 0, to = text.length): [number, number][] {
  const ranges: [number, number][] = []
  const aligned = splitAlignment(text.slice(0, to), from)
  if (aligned) {
    ranges.push(aligned.open, aligned.close)
    from = aligned.inner[0]
    to = aligned.inner[1]
  }
  for (const span of inlineSpans(text, from, to)) ranges.push(span.open, span.close)
  return ranges.sort((a, b) => a[0] - b[0])
}

/** The words a reader sees: formatting markers removed. */
export function plainText(text: string, from = 0): string {
  let out = text.slice(0, from)
  let cursor = from
  for (const [a, b] of markerRanges(text, from)) {
    if (a < cursor) continue
    out += text.slice(cursor, a)
    cursor = b
  }
  return out + text.slice(cursor)
}

/** Emphasis/code markers removed (alignment kept) — for telling prose from math. */
export function stripInlineMarks(text: string): string {
  const ranges = inlineSpans(text)
    .flatMap((s) => [s.open, s.close])
    .sort((a, b) => a[0] - b[0])
  let out = ""
  let cursor = 0
  for (const [a, b] of ranges) {
    out += text.slice(cursor, a)
    cursor = b
  }
  return out + text.slice(cursor)
}
