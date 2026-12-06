/**
 * Numbers the way each student writes them.
 *
 * Point mode (3.5): nothing changes.
 * Comma mode (3,5): a comma *between two digits* is a decimal mark, and `;`
 * separates list items and arguments — the convention spreadsheets use in
 * comma-decimal countries. `, ` (comma + space) still separates, so
 * `[1, 2]` keeps working.
 *
 * In comma mode, answers group digits with a thin space (12 345,5) rather
 * than a dot, so a copied answer can't be misread as a decimal elsewhere.
 */

import { codeMask, mapCode } from "../math/source"
import { fencedLines } from "./diagrams"
import { classifyLine } from "./line-classify"

export type DecimalMark = "." | ","
export type DecimalPreference = "auto" | DecimalMark

export interface NumberStyle {
  /** BCP 47 locale used for formatting. */
  locale: string
  decimal: DecimalMark
}

const POINT: NumberStyle = { locale: "en-US", decimal: "." }
let current: NumberStyle = POINT

export function decimalMarkOf(locale: string): DecimalMark {
  try {
    const part = new Intl.NumberFormat(locale, { numberingSystem: "latn" })
      .formatToParts(1.5)
      .find((p) => p.type === "decimal")
    return part?.value === "," ? "," : "."
  } catch {
    return "."
  }
}

/** Resolve the student's preference against their browser locale. */
export function resolveNumberStyle(pref: DecimalPreference, browserLocale: string): NumberStyle {
  const detected = decimalMarkOf(browserLocale)
  if (pref === "auto") return { locale: browserLocale, decimal: detected }
  if (pref === detected) return { locale: browserLocale, decimal: pref }
  return pref === "," ? { locale: "de-DE", decimal: "," } : POINT
}

export function getNumberStyle(): NumberStyle {
  return current
}

export function setNumberStyle(style: NumberStyle) {
  current = style
}

/**
 * What the student typed → what the engine reads. Length-preserving, so
 * editor positions (highlights, draggable numbers) stay aligned.
 */
export function delocalize(text: string, decimal: DecimalMark = current.decimal): string {
  if (decimal === ".") return text
  return mapCode(text, (code) => code.replace(/(?<=\d),(?=\d)/g, ".").replace(/;/g, ","))
}

/** Engine number text (`12.5`) → how the student writes it (`12,5`). */
export function localizeNumberText(s: string, decimal: DecimalMark = current.decimal): string {
  return decimal === "," ? s.replace(".", ",") : s
}

/** Separator between list items when showing a list. */
export function listSeparator(decimal: DecimalMark = current.decimal): string {
  return decimal === "," ? "; " : ", "
}

const THIN_SPACE = "\u202F" // narrow no-break space

/** Format a plain decimal number in the current style (no exponent handling). */
export function formatDecimal(
  n: number | bigint,
  maximumFractionDigits = 10,
  minimumFractionDigits = 0,
  useGrouping = true,
): string {
  const parts = new Intl.NumberFormat(current.locale, {
    maximumFractionDigits,
    minimumFractionDigits,
    useGrouping,
    numberingSystem: "latn",
  }).formatToParts(n)
  return parts
    .map((p) => {
      if (p.type === "group") return current.decimal === "," ? THIN_SPACE : ","
      if (p.type === "decimal") return current.decimal
      if (p.type === "minusSign") return "−"
      return p.value
    })
    .join("")
}

const PREF_KEY = "mathpad.decimal"

export function readDecimalPreference(): DecimalPreference {
  if (typeof window === "undefined") return "auto"
  try {
    const v = localStorage.getItem(PREF_KEY)
    return v === "." || v === "," ? v : "auto"
  } catch {
    return "auto"
  }
}

/** Apply (and remember) the student's preference. Returns the resolved style. */
export function applyDecimalPreference(pref: DecimalPreference, persist = true): NumberStyle {
  const style = resolveNumberStyle(pref, typeof navigator === "undefined" ? "en-US" : navigator.language)
  setNumberStyle(style)
  if (persist && typeof window !== "undefined") {
    try {
      if (pref === "auto") localStorage.removeItem(PREF_KEY)
      else localStorage.setItem(PREF_KEY, pref)
    } catch {
      /* Preference still applies for this session. */
    }
  }
  return style
}

/**
 * Rewrite notebook text written in point style (templates, cheatsheet) in
 * the student's style: `12.50` → `12,50`, list/argument `, ` → `; `.
 * Notes, headings and "quoted" text are left alone.
 */
export function localizeSource(text: string, decimal: DecimalMark = current.decimal): string {
  if (decimal === ".") return text
  const lines = text.split("\n")
  const fenced = fencedLines(lines) // Mermaid text is not ours to rewrite
  return lines
    .map((line, index) => {
      const t = line.trimStart()
      if (classifyLine(t) === "note" || t.startsWith("#") || fenced.has(index)) return line
      return mapCode(line, (code) => {
        // Keep already-localized decimal commas; canonical separators use spacing.
        return code.replace(/(?<=\d)\.(?=\d)/g, ",").replace(/,(?!\d)|(?<!\d),/g, ";")
      })
    })
    .join("\n")
}

/** Expand point-style matrix rows before semicolons become column separators. */
function explicitMatrixRows(line: string): string {
  if (!line.includes(";")) return line
  const mask = codeMask(line)
  const stack: { open: number; separators: number[] }[] = []
  const edits = new Map<number, string>()
  for (let i = 0; i < mask.length; i++) {
    const ch = mask[i]
    if ("[({".includes(ch)) {
      stack.push({ open: i, separators: [] })
    } else if (ch === ";") {
      const frame = stack.at(-1)
      if (frame && mask[frame.open] === "[") frame.separators.push(i)
    } else if ("])}".includes(ch)) {
      const frame = stack.pop()
      if (ch !== "]" || !frame || mask[frame.open] !== "[" || !frame.separators.length) continue
      edits.set(frame.open, "[[")
      edits.set(i, "]]")
      for (const separator of frame.separators) edits.set(separator, "],[")
      const last = frame.separators[frame.separators.length - 1]
      if (!line.slice(last + 1, i).trim()) edits.set(last, "")
    }
  }
  return edits.size ? line.replace(/[[;\]]/g, (ch, index: number) => edits.get(index) ?? ch) : line
}

/** Change syntax without changing values. Keep prose, strings, diagrams and images intact. */
export function convertSource(text: string, from: DecimalMark, to: DecimalMark): string {
  if (from === to) return text
  const lines = text.split("\n"),
    fenced = fencedLines(lines)
  return lines
    .map((line, i) => {
      if (fenced.has(i) || classifyLine(line.trimStart()) !== "math") return line
      const canonical = delocalize(line, from)
      return to === "."
        ? canonical
        : mapCode(explicitMatrixRows(canonical), (code) => code.replace(/,/g, ";").replace(/(?<=\d)\.(?=\d)/g, ","))
    })
    .join("\n")
}
