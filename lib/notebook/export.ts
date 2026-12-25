import { opensString } from "../math/source"
import { withoutAlignment } from "./line-format"
import { fencedLines } from "./diagrams"
import { formatAnswerDetails, friendlyError } from "./format"
import { lineToLatex, sourceToLatex } from "./latex"
import { answerArrowIndex, findInlineMath, isPictureLine, lineKind, type LineOutcome } from "./lines"

/** Keep comments authored after the answer marker, but not markers inside quoted text. */
function trailingComment(line: string, start: number): string {
  let quote = ""
  for (let i = start; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === "\\") i++
      else if (ch === quote) quote = ""
    } else if (opensString(line, i)) quote = ch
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
      else if (o.result) {
        const { text: answer, precision } = formatAnswerDetails(line.slice(0, arrow), o.result, {
          complete: true,
          deadline,
        })
        const marked = precision === "unqualified" ? answer : `≈ ${answer}`
        rendered = `${base} ${marked}${comment}`
      }
    }
    characters += rendered.length + (i ? 1 : 0)
    if (characters > 4_000_000)
      throw new Error("Export is too large. Split the notebook into smaller parts and try again.")
    // Sample after a batch of lines, as the value formatter does for nested items.
    if ((i + 1) % 128 === 0 && performance.now() > deadline)
      throw new Error("Export took too long. Split the notebook into smaller parts and try again.")
    lines.push(rendered)
  }
  return lines.join("\n")
}

/** Export a notebook as clean Markdown with LaTeX math (`$$...$$`) and notes. */
export function notebookToMarkdown(text: string, outcomes: LineOutcome[]): string {
  const rawLines = text.split("\n")
  const fenced = fencedLines(rawLines)
  const out: string[] = []
  rawLines.forEach((line, i) => {
    if (fenced.has(i) || isPictureLine(line)) {
      out.push(line)
      return
    }
    const kind = lineKind(line)
    if (kind === "blank" || kind === "heading" || kind === "subheading") {
      out.push(withoutAlignment(line).text)
      return
    }
    if (kind === "note") {
      const prose = withoutAlignment(line).text.replace(/^(\s*)\/\/\s?/, "$1")
      const spans = findInlineMath(prose)
      if (!spans.length) {
        out.push(prose)
        return
      }
      let converted = ""
      let pos = 0
      for (const span of spans) {
        converted += prose.slice(pos, span.from) + `$${sourceToLatex(span.expr)}$`
        pos = span.to
      }
      out.push(converted + prose.slice(pos))
      return
    }
    out.push(`$$${lineToLatex(line, outcomes[i])}$$`)
  })
  return out.join("\n")
}

export function downloadText(filename: string, text: string, mime = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = Object.assign(document.createElement("a"), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
