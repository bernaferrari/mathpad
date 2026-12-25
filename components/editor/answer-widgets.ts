import { toast } from "sonner"
import type { DataFramePreview } from "@/lib/math/transport"
import type { Work } from "@/lib/notebook/explain"
import type { AnswerPrecision } from "@/lib/notebook/format"
import { workToLatex } from "@/lib/notebook/latex"
import { typesetStep, type TypesetContext } from "@/lib/notebook/mathml"
import { typesetInto } from "@/lib/notebook/typeset"

export function markApproximate(element: HTMLElement, decorative = false) {
  element.dataset.approximate = ""
  const relation = document.createElement("span")
  relation.className = "np-answer-relation"
  relation.textContent = "≈"
  if (decorative) relation.setAttribute("aria-hidden", "true")
  element.append(relation)
}

export function answerEl(
  text: string,
  linePos: number,
  isOpen: boolean,
  precision: AnswerPrecision,
  isDataFrame = false,
  mathml: string | null = null,
  controlsId?: string,
  notice?: string,
) {
  const el = document.createElement("button")
  el.type = "button"
  el.className = "np-answer"
  el.contentEditable = "false"
  el.dataset.npAnswer = String(linePos)
  el.setAttribute("aria-expanded", String(isOpen))
  if (controlsId) el.setAttribute("aria-controls", controlsId)
  const detail = isDataFrame ? "table preview" : "the work"
  const approximate = precision !== "unqualified"
  if (approximate) markApproximate(el, true)
  el.setAttribute(
    "aria-label",
    `Answer ${text}. ${approximate ? "Approximate answer. " : ""}${isOpen ? "Hide" : "Show"} ${detail}`,
  )
  el.title = approximate
    ? `Approximate answer. ${isOpen ? "Hide" : "Show"} ${detail} (⌘↵)`
    : `${isOpen ? "Hide" : "Show"} ${detail} (⌘↵)`
  const value = document.createElement("span")
  value.className = "np-answer-value"
  if (mathml) {
    // Notation answers read as notation; the label above keeps the text form.
    value.classList.add("np-answer-math")
    value.innerHTML = `<math>${mathml}</math>`
  } else value.textContent = text
  el.appendChild(value)
  // A condition or caveat belongs beside the answer, not inside its highlight.
  if (notice) {
    value.textContent = text.slice(0, -` · ${notice}`.length)
    const aside = document.createElement("span")
    aside.className = "np-answer-notice"
    aside.textContent = notice
    el.appendChild(aside)
  }
  // Without this, mousedown moves the caret onto the line first — collapsing a
  // typeset fraction into wider raw text and shifting the button before mouseup.
  el.addEventListener("mousedown", (e) => e.preventDefault())
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      event.stopPropagation()
      el.click()
    }
  })
  return el
}

export function dataFramePreviewEl(preview: DataFramePreview, id?: string) {
  const el = document.createElement("span")
  if (id) el.id = id
  el.className = "np-work np-data-preview"
  el.contentEditable = "false"
  const scroll = document.createElement("span")
  scroll.className = "np-data-scroll"
  scroll.tabIndex = 0
  scroll.setAttribute("role", "region")
  scroll.setAttribute("aria-label", "Scrollable table preview")
  const table = document.createElement("table")
  const caption = document.createElement("caption")
  caption.textContent = "Table preview"
  table.appendChild(caption)
  const head = document.createElement("thead")
  const headings = document.createElement("tr")
  for (const name of preview.columns) {
    const th = document.createElement("th")
    th.scope = "col"
    th.textContent = name
    headings.appendChild(th)
  }
  head.appendChild(headings)
  table.appendChild(head)
  const body = document.createElement("tbody")
  for (const values of preview.rows) {
    const row = document.createElement("tr")
    for (const value of values) {
      const cell = document.createElement("td")
      cell.textContent = value
      row.appendChild(cell)
    }
    body.appendChild(row)
  }
  table.appendChild(body)
  scroll.appendChild(table)
  el.appendChild(scroll)
  const note = document.createElement("span")
  note.className = "np-data-note"
  const details = [
    `Showing ${preview.rows.length} of ${preview.totalRows} rows and ${preview.columns.length} of ${preview.totalColumns} columns`,
  ]
  if (preview.truncatedText) details.push("Long text shortened")
  note.textContent = details.join(". ") + "."
  el.appendChild(note)
  return el
}

export function errorEl(title: string, hint?: string, fix?: { label: string; apply: () => void }) {
  const el = document.createElement("span")
  el.className = "np-answer np-answer-error"
  el.contentEditable = "false"
  const value = document.createElement("span")
  value.className = "np-answer-value"
  value.textContent = title
  el.appendChild(value)
  // With a one-click fix the button says it all; a second "Did you mean" is noise.
  if (hint && !fix) {
    const h = document.createElement("span")
    h.className = "np-answer-hint"
    h.textContent = hint
    el.appendChild(h)
  }
  if (fix) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "np-fix"
    button.textContent = fix.label
    button.addEventListener("mousedown", (e) => e.preventDefault())
    button.addEventListener("click", fix.apply)
    el.appendChild(button)
  }
  return el
}

export function workEl(
  work: Work,
  answer: string,
  notation: Omit<TypesetContext, "styleSymbols">,
  change?: string,
  id?: string,
) {
  const el = document.createElement("span")
  if (id) el.id = id
  el.className = "np-work"
  el.contentEditable = "false"
  if (change) {
    const whatChanged = document.createElement("span")
    whatChanged.className = "np-work-change"
    whatChanged.textContent = change
    el.appendChild(whatChanged)
  }
  work.steps.forEach((step, i) => {
    const row = document.createElement("span")
    row.className = "np-work-row"
    const lhs = document.createElement("span")
    lhs.className = "np-work-lhs"
    // Equations (solve) are whole lines; otherwise rows read "= value".
    const relation = work.approximate && i === work.steps.length - 1 ? "≈" : "="
    lhs.textContent = work.equations
      ? i === 0 && work.label
        ? `${work.label}:`
        : ""
      : i === 0
        ? work.label
          ? `${work.label} =`
          : ""
        : relation
    const rhs = document.createElement("span")
    rhs.className = i === work.steps.length - 1 ? "np-work-rhs np-work-final" : "np-work-rhs"
    // Notation when the step is plain math; otherwise the light text form.
    const mathml = typesetStep(step, notation)
    if (mathml) {
      rhs.classList.add("np-work-math")
      rhs.innerHTML = `<math>${mathml}</math>`
    } else {
      typesetInto(rhs, step)
    }
    const note = document.createElement("span")
    note.className = "np-work-note"
    note.textContent = work.notes?.[i] ?? ""
    row.append(lhs, rhs, note)
    el.appendChild(row)
  })

  const actions = document.createElement("span")
  actions.className = "np-work-actions"
  const copyButton = (label: string, text: () => string, errorTitle: string) => {
    const copy = document.createElement("button")
    copy.type = "button"
    copy.className = "np-work-copy"
    copy.textContent = label
    copy.addEventListener("mousedown", (e) => e.preventDefault())
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text())
        copy.textContent = "Copied"
        setTimeout(() => (copy.textContent = label), 1200)
      } catch {
        copy.textContent = label
        toast.error(errorTitle, { description: "Check your browser’s clipboard permission and try again." })
      }
    })
    return copy
  }
  actions.append(
    copyButton("Copy answer", () => answer, "Couldn’t copy the answer"),
    copyButton("Copy LaTeX", () => workToLatex(work), "Couldn’t copy the LaTeX"),
  )
  el.appendChild(actions)
  return el
}
