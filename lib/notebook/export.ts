import { answerArrowIndex, type LineOutcome } from "./lines"
import { formatAnswer, friendlyError } from "./format"

/** Keep comments authored after the answer marker, but not markers inside quoted text. */
function trailingComment(line: string, start: number): string {
  let quote = ""
  for (let i = start; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === "\\") i++
      else if (ch === quote) quote = ""
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === "#" || (ch === "/" && line[i + 1] === "/")) {
      const spacing = line.slice(start, i).match(/\s*$/)?.[0] || " "
      return spacing + line.slice(i)
    }
  }
  return ""
}

/** Notebook text with each `=>` followed by its answer — for pasting into homework. */
export function textWithAnswers(text: string, outcomes: LineOutcome[]): string {
  const deadline = performance.now() + 1000
  const lines: string[] = []
  let characters = 0
  for (const [i, line] of text.split("\n").entries()) {
    const o = outcomes[i]
    const arrow = answerArrowIndex(line)
    let rendered = line
    if (o?.kind === "math" && arrow >= 0) {
      const base = line.slice(0, arrow + 2).trimEnd()
      const comment = trailingComment(line, arrow + 2)
      if (o.error) rendered = `${base} (${friendlyError(o.error).title})${comment}`
      else if (o.result) rendered = `${base} ${formatAnswer(line.slice(0, arrow), o.result, {complete: true, deadline})}${comment}`
    }
    characters += rendered.length + (i ? 1 : 0)
    if (characters > 4_000_000) throw new Error("Export is too large. Split the notebook into smaller parts and try again.")
    if (performance.now() > deadline) throw new Error("Export took too long. Split the notebook into smaller parts and try again.")
    lines.push(rendered)
  }
  return lines.join("\n")
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  const a = Object.assign(document.createElement("a"), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function slugify(title: string) {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "notebook"
  )
}
