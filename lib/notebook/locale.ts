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

import { fencedLines } from "./diagrams"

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
    const part = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")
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
  let out = ""
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') inString = !inString
    if (!inString && c === "," && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "")) out += "."
    else if (!inString && c === ";") out += ","
    else out += c
  }
  return out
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
export function formatDecimal(n: number, maximumFractionDigits = 10): string {
  const parts = new Intl.NumberFormat(current.locale, { maximumFractionDigits }).formatToParts(n)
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
  } catch { return "auto" }
}

/** Apply (and remember) the student's preference. Returns the resolved style. */
export function applyDecimalPreference(pref: DecimalPreference, persist = true): NumberStyle {
  const style = resolveNumberStyle(pref, typeof navigator === "undefined" ? "en-US" : navigator.language)
  setNumberStyle(style)
  if (persist && typeof window !== "undefined") {
    try {
      if (pref === "auto") localStorage.removeItem(PREF_KEY)
      else localStorage.setItem(PREF_KEY, pref)
    } catch { /* Preference still applies for this session. */ }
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
      if (t.startsWith("//") || t.startsWith("#") || fenced.has(index)) return line
      let out = ""
      let inString = false
      for (let i = 0; i < line.length; i++) {
        const c = line[i]
        if (c === '"') inString = !inString
        if (!inString && c === "." && /\d/.test(line[i - 1] ?? "") && /\d/.test(line[i + 1] ?? "")) out += ","
        // Separator commas only — a comma between digits is already a decimal.
        else if (!inString && c === "," && !(/\d/.test(line[i - 1] ?? "") && /\d/.test(line[i + 1] ?? ""))) out += ";"
        else out += c
      }
      return out
    })
    .join("\n")
}
