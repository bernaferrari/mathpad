/**
 * LaTeX for work steps and whole notebooks — paste into Overleaf, Google Docs
 * (with an equation add-on), Notion, or a lab report.
 */
import type { Work } from "./explain"
import { fencedLines } from "./diagrams"
import { formatAnswer } from "./format"
import { GREEK } from "./greek"
import { answerArrowIndex, isPictureLine, lineKind, type LineOutcome } from "./lines"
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

const TEX_FUNCS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "ln", "log", "exp", "det", "min", "max"])

function texName(name: string) {
  if (Object.hasOwn(GREEK, name)) return `\\${name}`
  if (TEX_FUNCS.has(name)) return `\\${name}`
  return name.length > 1 ? `\\mathrm{${name.replace(/_/g, "\\_")}}` : name
}

function escapeLatexText(text: string): string {
  return text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([#$%&_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
}

/** One expression (as shown in a work step or notebook line) to LaTeX. */
export function toLatex(step: string): string {
  const comma = getNumberStyle().decimal === ","
  let s = step
    // Digit groups: drop "," (point mode) or keep a thin space (comma mode).
    .replace(comma ? /(\d)\u202F(?=\d{3})/g : /(\d),(?=\d{3}\b)/g, comma ? "$1\\," : "$1")
    // A decimal comma needs braces, or LaTeX adds a space after it.
    .replace(comma ? /(\d),(\d)/g : /$^/g, "$1{,}$2")
    .replace(/\bsqrt\(([^()]*)\)/g, "\\sqrt{$1}")
    .replace(/\bcbrt\(([^()]*)\)/g, "\\sqrt[3]{$1}")
    .replace(/\bln(?=\s*\()/g, "\\ln")
    .replace(/(\d(?:\.\d+)?) × 10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, m, sup: string) => {
      const exp = sup.replace(/./g, (c) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c) === 0 ? "-" : String("⁻⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c) - 1))
      return `${m} \\times 10^{${exp}}`
    })
  // Exponents: x^2, x^(n+1), x^-1 → x^{…}
  s = s.replace(/\^(\((?:[^()]|\([^()]*\))*\)|[−-]?[\p{L}\p{N}_.]+)/gu, (_, e: string) => {
    const inner = e.startsWith("(") ? e.slice(1, -1) : e
    return `^{${inner}}`
  })
  s = s.replace(/\s*\*\s*/g, " \\times ")
  s = s.replace(/[×÷−∞°²³±√]|\p{Script=Greek}/gu, (c) => (GLYPH_TO_TEX[c] ? ` ${GLYPH_TO_TEX[c]} ` : c))
  // Words between equations ("x = 3 or x = 2") read as text, not a variable.
  s = s.replace(/ or /g, " \\quad\\text{or}\\quad ")
  // Multi-letter names upright: speed → \mathrm{speed}; keep TeX commands intact.
  s = s.replace(/\\text\{[^}]*\}|\\[a-zA-Z]+|\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, (w) => (w.startsWith("\\") ? w : texName(w)))
  s = s.replace(/(?<!\\)%/g, "\\%")
  return s.replace(/\s+/g, " ").replace(/\{ /g, "{").replace(/ \}/g, "}").trim()
}

/** Convert a single notebook math line (and optional evaluated result) to LaTeX. */
export function lineToLatex(line: string, outcome?: LineOutcome): string {
  const arrow = answerArrowIndex(line)
  const raw = (arrow === -1 ? line : line.slice(0, arrow)).trim()
  const expr = toLatex(raw)
  if (arrow !== -1 && outcome?.result && outcome.result.type !== "error") {
    const ans = formatAnswer(raw, outcome.result, { complete: true })
    return `${expr} = ${toLatex(ans)}`
  }
  return expr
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
    const relation = work.approximate && i === work.steps.length - 1 ? "\\approx" : "="
    return `${lhs} &${relation} ${toLatex(step)}`
  })
  if (!work.label) lines[0] = lines[0].replace(/^ &= /, "& ")
  return `\\begin{aligned}\n${lines.map((l) => `  ${l.trim()}`).join(" \\\\\n")}\n\\end{aligned}`
}

/** Convert a full notebook into a clean, standalone LaTeX document (.tex). */
export function notebookToLatex(title: string, text: string, outcomes: LineOutcome[]): string {
  const rawLines = text.split("\n")
  const fenced = fencedLines(rawLines)
  const body: string[] = []
  let mathBuffer: string[] = []

  const flushMath = () => {
    if (!mathBuffer.length) return
    if (mathBuffer.length === 1) {
      body.push(`\\[\n  ${mathBuffer[0]}\n\\]`)
    } else {
      body.push(`\\begin{align*}\n${mathBuffer.map((l) => `  ${l.replace(/ = /, " &= ")}`).join(" \\\\\n")}\n\\end{align*}`)
    }
    mathBuffer = []
  }

  rawLines.forEach((line, i) => {
    if (fenced.has(i) || isPictureLine(line)) {
      flushMath()
      return
    }
    const kind = lineKind(line)
    if (kind === "blank") {
      flushMath()
      return
    }
    if (kind === "heading") {
      flushMath()
      body.push(`\\section*{${escapeLatexText(line.trim().replace(/^#\s+/, ""))}}`)
      return
    }
    if (kind === "subheading") {
      flushMath()
      body.push(`\\subsection*{${escapeLatexText(line.trim().replace(/^##\s+/, ""))}}`)
      return
    }
    if (kind === "note") {
      flushMath()
      const clean = line.trim().replace(/^\/\/\s*/, "")
      if (clean) body.push(escapeLatexText(clean))
      return
    }
    mathBuffer.push(lineToLatex(line, outcomes[i]))
  })
  flushMath()

  return [
    "\\documentclass[11pt]{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{amsmath,amssymb}",
    "\\usepackage[margin=1in]{geometry}",
    "",
    `% Exported from MathPad — ${title}`,
    "\\begin{document}",
    "",
    body.join("\n\n"),
    "",
    "\\end{document}",
    "",
  ].join("\n")
}
