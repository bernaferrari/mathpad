import { answerArrowIndex, type LineOutcome } from "./lines"
import { formatResult, friendlyError } from "./format"

/** Notebook text with each `=>` followed by its answer — for pasting into homework. */
export function textWithAnswers(text: string, outcomes: LineOutcome[]): string {
  return text
    .split("\n")
    .map((line, i) => {
      const o = outcomes[i]
      const arrow = answerArrowIndex(line)
      if (!o || o.kind !== "math" || arrow < 0) return line
      const base = line.slice(0, arrow + 2).trimEnd()
      if (o.error) return `${base} (${friendlyError(o.error).title})`
      if (o.result) return `${base} ${formatResult(o.result)}`
      return line
    })
    .join("\n")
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
