import { lineKind } from "@/lib/notebook/lines"
import { localizeNumberText, localizeSource, type DecimalMark } from "@/lib/notebook/locale"
import { typesetLine } from "@/lib/notebook/mathml"
import { typeset } from "@/lib/notebook/typeset"
import { DEMOS, type DemoPreviews, type PreviewLine } from "./demos"

/** A notebook drawn statically: answers (or mistakes) and unfolded work by line index. */
export interface StaticSource {
  source: string
  answers: Record<number, string | { error: string; hint: string }>
  inline?: Record<string, string>
  work?: Record<number, { label?: string; steps: string[] }>
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * The demo as the editor draws it when no line has the caret: typeset math,
 * answers beside it. Built on the server so the page opens already looking
 * like the live notebook, which then takes over without a visible change.
 */
export function renderPreview(demo: StaticSource, decimal: DecimalMark): PreviewLine[] {
  const lines = localizeSource(demo.source, decimal).split("\n")
  const variables = new Set<string>()
  const functions = new Set<string>()
  for (const line of lines) {
    const fn = line.match(/^\s*([a-zA-Z_]\w*)\s*\([^)]*\)\s*=(?![=>])/)
    if (fn) functions.add(fn[1])
    else {
      const v = line.match(/^\s*([a-zA-Z_]\w*)\s*=(?![=>])/)
      if (v) variables.add(v[1])
    }
  }
  return lines.map((text, index) => {
    const kind = lineKind(text)
    if (kind === "blank") return { html: "<br>" }
    if (kind === "heading") {
      return { className: "np-heading", html: `<span class="np-marker"># </span>${escape(text.slice(2))}` }
    }
    if (kind === "note") {
      const html = escape(text).replace(/\$\{([a-zA-Z_]\w*)\}/g, (raw, name: string) =>
        demo.inline?.[name] !== undefined
          ? `<span class="np-inline-val">${escape(localizeNumberText(demo.inline[name], decimal))}</span>`
          : raw,
      )
      return { className: "np-note", html }
    }
    const answer = demo.answers[index]
    const work = demo.work?.[index]
    const answerHtml = (answer === undefined
      ? ""
      : typeof answer === "string"
        ? `<span class="np-answer"><span class="np-answer-value">${escape(localizeNumberText(answer, decimal))}</span></span>`
        : `<span class="np-answer np-answer-error"><span class="np-answer-value">${escape(answer.error)}</span><span class="np-answer-hint">${escape(answer.hint)}</span></span>`)
      + (work ? workHtml(work) : "")
    const t = typesetLine(text, { decimal, variables, functions, styleSymbols: true })
    if (!t) return { html: escape(text) + answerHtml }
    const math = t.mathml.replace(/data-np-k="(\d+)"/g, (_, k) =>
      t.numbers[Number(k)] ? `class="np-num" data-np-num="" data-np-k="${k}"` : "",
    )
    const rest = escape(text.slice(t.replaces)).replace(
      "=&gt;",
      `<span class="np-arrow np-glyph" data-glyph="⇒">=&gt;</span>`,
    )
    return {
      className: t.mathml.includes("<mfrac") ? "np-line-math np-line-frac" : "np-line-math",
      html: `<span class="np-typeset"><math>${math}</math></span>${rest}${answerHtml}`,
    }
  })
}

export function renderPreviews(): DemoPreviews {
  return Object.fromEntries(
    DEMOS.map((d) => [d.id, { ".": renderPreview(d, "."), ",": renderPreview(d, ",") }]),
  ) as DemoPreviews
}

function workHtml(work: { label?: string; steps: string[] }): string {
  const rows = work.steps.map((step, i) => {
    const rhs = typeset(step).map((seg) => (seg.sup ? `<sup>${escape(seg.text)}</sup>` : escape(seg.text))).join("")
    const lhs = i === 0 ? (work.label ? `${escape(work.label)} =` : "") : "="
    const final = i === work.steps.length - 1 ? " np-work-final" : ""
    return `<span class="np-work-row"><span class="np-work-lhs">${lhs}</span><span class="np-work-rhs${final}">${rhs}</span><span class="np-work-note"></span></span>`
  })
  return `<span class="np-work np-work-static">${rows.join("")}</span>`
}
