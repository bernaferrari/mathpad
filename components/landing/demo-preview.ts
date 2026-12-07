import { lineKind } from "@/lib/notebook/lines"
import { localizeNumberText, localizeSource, type DecimalMark } from "@/lib/notebook/locale"
import { lineClass, typesetLine, typesetStep } from "@/lib/notebook/mathml"
import { typeset } from "@/lib/notebook/typeset"
import { MathEngine } from "@/lib/math-engine"
import { isPlotPayload } from "@/lib/notebook/plot-types"
import { sparkline } from "@/lib/notebook/sparkline"
import { inlinePlotMarkup, sparkMarkup } from "@/components/editor/plot-widgets"
import { DEMOS, type DemoPreviews, type PreviewLine } from "./demos"

/** A notebook drawn statically: answers (or mistakes) and unfolded work by line index. */
export interface StaticSource {
  source: string
  answers: Record<number, string | { error: string; hint: string }>
  inline?: Record<string, string>
  approximate?: number[]
  work?: Record<number, { label?: string; steps: string[]; approximate?: boolean }>
  /** Where names are defined, when `source` is an excerpt of a larger notebook. */
  scope?: string
}

/**
 * The pictures the editor draws beside lines — the mini graph after `f(x) = …`
 * and the card under `plot(…) =>` — by line index, from the real engine, so
 * the static page shows exactly what the live notebook will.
 */
function lineWidgets(source: string): Record<number, string> {
  const lines = source.split("\n")
  const at = new Map<number, number>()
  const doc = {
    textContent: source,
    descendants(visit: (node: { type: { name: string }; textContent: string }, pos: number) => void) {
      let pos = 0
      lines.forEach((textContent, index) => {
        at.set(pos, index)
        visit({ type: { name: "paragraph" }, textContent }, pos)
        pos += textContent.length + 2
      })
    },
  }
  const out: Record<number, string> = {}
  let processed
  try {
    processed = new MathEngine().process(doc).doc
  } catch {
    return out
  }
  lines.forEach((line, index) => {
    const fn = line.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?![=>])/)
    if (!fn) return
    const spark = sparkline(fn[1], processed.variables, processed.functions)
    if (spark) out[index] = sparkMarkup(fn[1], spark)
  })
  for (const [pos, result] of processed.results) {
    const index = at.get(pos)
    if (index !== undefined && isPlotPayload(result.value))
      out[index] = (out[index] ?? "") + inlinePlotMarkup(result.value)
  }
  return out
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * The demo as the editor draws it when no line has the caret: typeset math,
 * answers beside it. Built on the server so the page opens already looking
 * like the live notebook, which then takes over without a visible change.
 */
export function renderPreview(demo: StaticSource, decimal: DecimalMark): PreviewLine[] {
  const lines = localizeSource(demo.source, decimal).split("\n")
  const widgets = lineWidgets(demo.source)
  const variables = new Set<string>()
  const functions = new Set<string>()
  for (const line of demo.scope ? demo.scope.split("\n") : lines) {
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
      return { className: "np-heading", html: `<span class="np-marker"># </span>${escapeHtml(text.slice(2))}` }
    }
    if (kind === "note") {
      const html = escapeHtml(text).replace(/\$\{([a-zA-Z_]\w*)\}/g, (raw, name: string) =>
        demo.inline?.[name] !== undefined
          ? `<span class="np-inline-val">${escapeHtml(localizeNumberText(demo.inline[name], decimal))}</span>`
          : raw,
      )
      return { className: "np-note", html }
    }
    const answer = demo.answers[index]
    const work = demo.work?.[index]
    const approximate = demo.approximate?.includes(index) || work?.approximate
    const relation = approximate ? '<span class="np-answer-relation" aria-label="Approximately">≈</span> ' : ""
    const answerHtml =
      (answer === undefined
        ? ""
        : typeof answer === "string"
          ? `<span class="np-answer">${relation}<span class="np-answer-value">${escapeHtml(localizeNumberText(answer, decimal))}</span></span>`
          : `<span class="np-answer np-answer-error"><span class="np-answer-value">${escapeHtml(answer.error)}</span><span class="np-answer-hint">${escapeHtml(answer.hint)}</span></span>`) +
      (work ? workHtml(work, { decimal, variables, functions }) : "") +
      (widgets[index] ?? "")
    const t = typesetLine(text, { decimal, variables, functions, styleSymbols: true })
    if (!t) return { html: escapeHtml(text) + answerHtml }
    const math = t.mathml.replace(/data-np-k="(\d+)"/g, (_, k) =>
      t.numbers[Number(k)]
        ? `class="np-num" data-np-num="" data-np-k="${k}" data-np-off="${t.numbers[Number(k)].start}"`
        : "",
    )
    // Same shape as the live editor: typed spaces before `=>` draw as one gap.
    const rest = escapeHtml(text.slice(t.replaces)).replace(
      /([ \t]*)=&gt;/,
      (_, gap: string) =>
        (gap ? `<span class="np-arrow-gap">${gap}</span>` : "") + `<span class="np-arrow np-result-arrow">=&gt;</span>`,
    )
    return {
      className: lineClass(t.mathml),
      html: `<span class="np-typeset"><math>${math}</math></span>${rest}${answerHtml}`,
    }
  })
}

export function renderPreviews(): DemoPreviews {
  return Object.fromEntries(
    DEMOS.map((d) => [d.id, { ".": renderPreview(d, "."), ",": renderPreview(d, ",") }]),
  ) as DemoPreviews
}

function workHtml(
  work: { label?: string; steps: string[]; approximate?: boolean },
  notation: { decimal: DecimalMark; variables: Set<string>; functions: Set<string> },
): string {
  const rows = work.steps.map((step, i) => {
    const math = typesetStep(step, notation)
    const rhs = math
      ? `<math>${math}</math>`
      : typeset(step)
          .map((seg) => (seg.sup ? `<sup>${escapeHtml(seg.text)}</sup>` : escapeHtml(seg.text)))
          .join("")
    const relation = work.approximate && i === work.steps.length - 1 ? "≈" : "="
    const lhs = i === 0 ? (work.label ? `${escapeHtml(work.label)} =` : "") : relation
    const final = i === work.steps.length - 1 ? " np-work-final" : ""
    return `<span class="np-work-row"><span class="np-work-lhs">${lhs}</span><span class="np-work-rhs${final}${math ? " np-work-math" : ""}">${rhs}</span><span class="np-work-note"></span></span>`
  })
  return `<span class="np-work np-work-static">${rows.join("")}</span>`
}

/**
 * A few formula lines from a template, for its card: the lines that show what
 * the notebook does (`peak = vy^2 / (2 * g)`), not its plain inputs.
 */
export function templateExcerpt(text: string, count = 3): PreviewLine[] {
  const math = text.split("\n").filter((l) => lineKind(l) === "math" && !l.trimStart().startsWith("```"))
  const formula = (l: string) => /[a-zA-Z_]\w*\s*(?:\([^)]*\))?\s*=[^=>]*[a-zA-Z(]/.test(l.replace(/=>.*$/, ""))
  const picked = [...math.filter(formula), ...math.filter((l) => !formula(l))].slice(0, count)
  const source = math
    .filter((l) => picked.includes(l))
    .map((l) => l.replace(/\s*=>.*$/, ""))
    .join("\n")
  return renderPreview({ source, answers: {}, scope: text }, ".")
}
