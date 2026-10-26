/**
 * LaTeX for work steps — paste into Overleaf, Google Docs (with an equation
 * add-on), Notion, or a lab report.
 */
import type { Work } from "./explain"
import { GREEK } from "./greek"
import { getNumberStyle } from "./locale"

const GLYPH_TO_TEX: Record<string, string> = {
  "×": "\\times",
  "÷": "\\div",
  "−": "-",
  "∞": "\\infty",
  "°": "^{\\circ}",
  "²": "^{2}",
  "³": "^{3}",
  "±": "\\pm",
  "√": "\\sqrt",
}

// θ → \theta (built from the Greek name table so both stay in sync)
for (const [name, glyph] of Object.entries(GREEK)) GLYPH_TO_TEX[glyph] = `\\${name}`

function texName(name: string) {
  return name.length > 1 ? `\\mathrm{${name.replace(/_/g, "\\_")}}` : name
}

/** One expression (as shown in a work step) to LaTeX. */
export function toLatex(step: string): string {
  const comma = getNumberStyle().decimal === ","
  let s = step
    // Digit groups: drop "," (point mode) or keep a thin space (comma mode).
    .replace(comma ? /(\d)\u202F(?=\d{3})/g : /(\d),(?=\d{3}\b)/g, comma ? "$1\\," : "$1")
    // A decimal comma needs braces, or LaTeX adds a space after it.
    .replace(comma ? /(\d),(\d)/g : /$^/g, "$1{,}$2")
    .replace(/\bsqrt\(([^()]*)\)/g, "\\sqrt{$1}")
    .replace(/\bcbrt\(([^()]*)\)/g, "\\sqrt[3]{$1}")
    .replace(/(\d(?:\.\d+)?) × 10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, m, sup: string) => {
      const exp = sup.replace(/./g, (c) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c) === 0 ? "-" : String("⁻⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c) - 1))
      return `${m} \\times 10^{${exp}}`
    })
  // Exponents: x^2, x^(n+1), x^-1 → x^{…}
  s = s.replace(/\^(\((?:[^()]|\([^()]*\))*\)|[−-]?[\p{L}\p{N}_.]+)/gu, (_, e: string) => {
    const inner = e.startsWith("(") ? e.slice(1, -1) : e
    return `^{${inner}}`
  })
  s = s.replace(/[×÷−∞°²³±√]|\p{Script=Greek}/gu, (c) => (GLYPH_TO_TEX[c] ? ` ${GLYPH_TO_TEX[c]} ` : c))
  // Words between equations ("x = 3 or x = 2") read as text, not a variable.
  s = s.replace(/ or /g, " \\quad\\text{or}\\quad ")
  // Multi-letter names upright: speed → \mathrm{speed}; keep TeX commands intact.
  s = s.replace(/\\text\{[^}]*\}|\\[a-zA-Z]+|\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, (w) => (w.startsWith("\\") ? w : texName(w)))
  s = s.replace(/(?<!\\)%/g, "\\%")
  return s.replace(/\s+/g, " ").replace(/\{ /g, "{").replace(/ \}/g, "}").trim()
}

/** A whole worked answer as an aligned block. */
export function workToLatex(work: Work): string {
  if (work.equations) {
    const rows = work.steps.map((step, i) => {
      const note = work.notes?.[i]
      return `  & ${toLatex(step)}${note ? ` && \\text{${note}}` : ""}`
    })
    return `\\begin{aligned}\n${rows.join(" \\\\\n")}\n\\end{aligned}`
  }
  const lines = work.steps.map((step, i) => {
    const lhs = i === 0 ? (work.label ? toLatex(work.label) : "") : ""
    return `${lhs} &= ${toLatex(step)}`
  })
  if (!work.label) lines[0] = lines[0].replace(/^ &= /, "& ")
  return `\\begin{aligned}\n${lines.map((l) => `  ${l.trim()}`).join(" \\\\\n")}\n\\end{aligned}`
}
