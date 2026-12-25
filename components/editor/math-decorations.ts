// Builds the answer, working and source decorations for every notebook line.

import type { Node as PMNode } from "@tiptap/pm/model"
import { type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import type { Quantity } from "@/lib/math/types"
import { registerSourcePosition } from "./source-position"
import type { DataFramePreview } from "@/lib/math/transport"
import type { NotebookEvaluation } from "@/lib/math/notebook.worker"
import { codeMask } from "@/lib/math/source"
import { resolveUnit } from "@/lib/math/units"
import { symbolNotes } from "@/lib/notebook/symbol-notes"
import { ScopeReader } from "@/lib/math/scope-history"
import { explainLine } from "@/lib/notebook/explain"
import { fencedLines } from "@/lib/notebook/diagrams"
import { closestName } from "@/lib/notebook/did-you-mean"
import { formatAnswer, formatAnswerDetails, formatValue, friendlyError, isProseWord } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import { inlinePlotEl, sparkEl } from "./plot-widgets"
import { answerEl, dataFramePreviewEl, errorEl, workEl } from "./answer-widgets"
import type { PlotPayload } from "@/lib/notebook/plot-types"
import { definedNameSpan, typesetAnswer } from "@/lib/notebook/mathml"
import { hueStyle } from "@/lib/notebook/symbol-hue"
import {
  answerArrowIndex,
  isPictureLine,
  lineKind,
  sanitizePendingEditLine,
  type LineOutcome,
} from "@/lib/notebook/lines"
import type { EvaluationResult } from "@/lib/math/types"
import { delocalize, getNumberStyle, type DecimalMark } from "@/lib/notebook/locale"
import { sourceNumberTokens } from "@/lib/notebook/number-tokens"
import {
  IDENT_RE,
  type InputEditEvidence,
  type MathOptions,
  type PluginState,
  docLines,
  mathPluginKey,
  symbolClass,
  widgetObjKey,
} from "./math-state"
import { defineAbove, knownNames, replaceWord } from "./math-actions"

export function differingNumber(
  beforeLine: string,
  afterLine: string,
  decimal: DecimalMark,
): { before: string; after: string } | null {
  if (beforeLine === afterLine) return null
  if (lineKind(beforeLine) !== "math" || lineKind(afterLine) !== "math") return null
  // Real literals of the input part only — never past the answer arrow, never
  // digits inside comments, identifiers or strings (they are not number tokens).
  const tokens = (line: string) => {
    const arrow = answerArrowIndex(line)
    return sourceNumberTokens(arrow === -1 ? line : line.slice(0, arrow), decimal)
  }
  const beforeTokens = tokens(beforeLine)
  const afterTokens = tokens(afterLine)
  if (!beforeTokens.length || beforeTokens.length !== afterTokens.length) return null
  // Pairwise by position in the token stream: exactly one pair may differ.
  let differing = -1
  for (let i = 0; i < beforeTokens.length; i++) {
    if (beforeTokens[i].text === afterTokens[i].text) continue
    if (differing !== -1) return null
    differing = i
  }
  if (differing === -1) return null
  const bt = beforeTokens[differing]
  const at = afterTokens[differing]
  // The raw source apart from this one token is identical.
  if (beforeLine.slice(0, bt.start) !== afterLine.slice(0, at.start)) return null
  if (beforeLine.slice(bt.end) !== afterLine.slice(at.end)) return null
  return { before: bt.text, after: at.text }
}

// "What changed?" compares like with like: finite numbers with numbers,
// quantities of one dimension together — a conversion's number-with-unit and
// an ordinary quantity of the same dimension are the same kind of answer.
function comparisonKind(result: EvaluationResult | undefined): string | null {
  if (!result || (result.type !== "number" && result.type !== "quantity")) return null
  const quantity = result.type === "quantity"
  const amount = quantity ? (result.value as Partial<Quantity> | undefined) : undefined
  const value = quantity ? amount?.val : result.value
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const unit = quantity ? amount?.unit : result.unit
  if (!quantity && unit === undefined) return "number"
  const dimension = typeof unit === "string" ? resolveUnit(unit)?.type : undefined
  return dimension === undefined ? null : `quantity:${dimension}`
}

function comparableAnswers(a: EvaluationResult | undefined, b: EvaluationResult): boolean {
  const kind = comparisonKind(a)
  return kind !== null && kind === comparisonKind(b)
}

export interface ChangeSeed {
  edit: InputEditEvidence
  /** Token computed once from the before/after edited line. */
  token: { before: string; after: string }
  beforeLines: string[]
}

export function build(
  doc: PMNode,
  prev: Pick<PluginState, "cache" | "open" | "showAll" | "pendingCalculation" | "inputEdit" | "changes">,
  options: MathOptions,
  evaluation?: NotebookEvaluation,
  changeSeed?: ChangeSeed,
  /** The line whose work this very transaction explicitly opened — the only panel that animates. */
  openedLine?: number,
): PluginState {
  const allLines = docLines(doc)
  const fenced = fencedLines(allLines)
  allLines.forEach((line, i) => isPictureLine(line) && fenced.add(i)) // images aren't math either
  const empty: NotebookEvaluation = {
    doc: { variables: {}, functions: {}, results: new Map(), errors: new Map(), decorations: [] },
    scopes: { lines: [] },
    sparklines: {},
  }
  const { doc: processed, scopes: cache } = evaluation ?? empty
  const workScopes = new ScopeReader(cache)
  const decorations: Decoration[] = []
  const lines: LineOutcome[] = []
  const open = new Set(prev.open)
  // One document pass answers "what changed?": the comparison for each line is
  // derived where its own fresh answer is already in hand, never re-scanned.
  const changes = changeSeed ? new Map<number, string>() : prev.changes
  const inputPart = changeSeed ? `Input: ${changeSeed.token.before} → ${changeSeed.token.after}` : null
  let index = 0

  doc.forEach((node, pos) => {
    const lineIndex = index++
    const text = node.textContent
    const kind = lineKind(text)
    const outcome: LineOutcome = { line: lineIndex, kind }
    lines.push(outcome)
    if (fenced.has(lineIndex)) return // diagrams are drawn by the diagram plugin
    const from = pos + 1
    const end = pos + node.nodeSize - 1
    const lead = text.length - text.trimStart().length

    if (kind === "heading" || kind === "subheading" || kind === "note") {
      const trimmed = text.trimStart()
      const isBullet = kind === "note" && /^[-*]\s+\S/.test(trimmed)
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: isBullet ? "np-note np-note-bullet" : `np-${kind}`,
        }),
      )
      const marker = kind === "note" ? (trimmed.startsWith("//") ? 2 : 0) : kind === "heading" ? 2 : 3
      if (marker) {
        decorations.push(Decoration.inline(from + lead, from + lead + marker, { class: "np-marker" }))
      } else if (isBullet) {
        decorations.push(Decoration.inline(from + lead, from + lead + 1, { class: "np-bullet-marker" }))
      }
      return
    }
    if (kind === "blank") return

    const arrow = answerArrowIndex(text)
    const input = arrow === -1 ? text : text.slice(0, arrow)

    const code = codeMask(input)
    for (const m of sourceNumberTokens(input, getNumberStyle().decimal)) {
      const start = from + m.start
      decorations.push(
        Decoration.inline(
          start,
          start + m.text.length,
          { class: "np-num", "data-np-num": "" },
          { sourceVisible: true },
        ),
      )
    }

    const defined = definedNameSpan(input)
    for (const m of code.matchAll(IDENT_RE)) {
      const name = m[0]
      const isFn = processed.functions[name] !== undefined || processed.functions[name.toLowerCase()] !== undefined
      const isVar = !isFn && processed.variables[name] !== undefined
      if (!isVar && !isFn) continue
      const start = from + m.index!
      decorations.push(
        Decoration.inline(
          start,
          start + name.length,
          { class: symbolClass(isFn, m.index === defined?.[0]), style: hueStyle(name) },
          { sourceVisible: true },
        ),
      )
    }

    // f(x) = … gets a mini graph of its shape.
    const fnDef = input.match(/^\s*([a-zA-Z_]\w*)\s*\(\s*[a-zA-Z_]\w*\s*\)\s*=(?!>)/)
    const fn = fnDef ? (processed.functions[fnDef[1].toLowerCase()] ?? processed.functions[fnDef[1]]) : undefined
    if (fn && fn.params.length === 1) {
      const spark = evaluation?.sparklines[pos]
      if (spark) {
        decorations.push(
          Decoration.widget(
            end,
            (view, getPos) =>
              sparkEl(
                fn.name,
                spark,
                options.onOpenGraph
                  ? () => {
                      const position = getPos()
                      if (position === undefined) return
                      const line = view.state.doc.resolve(position).index(0)
                      const scopes = mathPluginKey.getState(view.state)?.evaluation?.scopes
                      const definition = scopes?.lines[line]?.function?.[1]
                      if (definition) options.onOpenGraph?.({ line, definition })
                    }
                  : undefined,
              ),
            {
              side: 1,
              key: `s:${fn.name}:${spark.path}`,
              ignoreSelection: true,
            },
          ),
        )
      }
    }

    const result = processed.results.get(pos)
    const engineError = processed.errors.get(pos)
    const errorMessage = engineError ?? (result?.type === "error" ? String(result.value) : undefined)

    if (arrow !== -1) {
      decorations.push(
        Decoration.inline(from + arrow, from + arrow + 2, { class: "np-arrow" }, { sourceVisible: true }),
      )
    }

    if (errorMessage) {
      outcome.error = errorMessage
      const friendly = friendlyError(errorMessage)
      // A typo? Offer the closest name the notebook (or MathPad) knows.
      const unknown = errorMessage.match(/^(?:Undefined variable|Unknown function): (\w+)$/)?.[1]
      // Only offer a fix the button can apply: the typo must be on this line.
      const onThisLine = unknown && new RegExp(`\\b${unknown}\\b`).test(text)
      // A one- or two-letter name is a symbol of its own: only the notebook's
      // own names can be what it meant (`a` for `A`), never a unit like N.
      const candidates =
        unknown && unknown.length <= 2 && !errorMessage.startsWith("Unknown function")
          ? Object.keys(processed.variables)
          : knownNames(processed, errorMessage.startsWith("Unknown function"))
      const fix = onThisLine ? closestName(unknown, candidates) : null
      const hint = fix ? `Did you mean ${prettyName(fix)}?` : friendly.hint
      // Not a typo, just missing: one click defines it on a new line above.
      const isCall = errorMessage.startsWith("Unknown function")
      const define = !fix && unknown && onThisLine && !isProseWord(unknown) ? unknown : null
      decorations.push(
        Decoration.widget(
          end,
          (view, getPos) =>
            errorEl(
              friendly.title,
              hint,
              fix && unknown
                ? { label: `Use ${prettyName(fix)}?`, apply: () => replaceWord(view, getPos(), unknown, fix) }
                : define
                  ? {
                      label: isCall ? `Define ${define}(x)` : `Define ${prettyName(define)}`,
                      apply: () => defineAbove(view, getPos(), define, isCall),
                    }
                  : undefined,
            ),
          {
            side: 1,
            key: `e:${friendly.title}:${fix ?? ""}:${define ?? ""}`,
            ignoreSelection: true,
            sourceVisible: true,
          },
        ),
      )
      return
    }

    if (arrow === -1 || !result) return
    outcome.result = result
    const { text: shown, precision, notice } = formatAnswerDetails(input, result)
    if (changeSeed && changes && inputPart && lineIndex >= changeSeed.edit.index) {
      const beforeInput = changeSeed.beforeLines[lineIndex]
      // Downstream lines only describe answers whose own source is untouched.
      if (beforeInput !== undefined && (lineIndex === changeSeed.edit.index || beforeInput === text)) {
        const beforeOutcome = changeSeed.edit.beforeSnapshot.lines[lineIndex]
        if (comparableAnswers(beforeOutcome?.result, result)) {
          const beforeArrow = answerArrowIndex(beforeInput)
          const beforeShown =
            beforeArrow === -1 ? null : formatAnswer(beforeInput.slice(0, beforeArrow), beforeOutcome!.result!)
          // Only an answer that observably changed is worth a quiet line — an
          // unchanged answer is no answer to "what changed?".
          if (beforeShown !== null && beforeShown !== shown) {
            changes.set(lineIndex, `${inputPart} · Answer: ${beforeShown} → ${shown}`)
          }
        }
      }
    }
    const isOpen = prev.showAll || open.has(pos)
    // Exact wide integers only survive in the text form — keep it for those.
    const answerMath =
      notice || result.exactIntegers || result.exactInteger !== undefined
        ? null
        : typesetAnswer(
            result.value,
            shown,
            {
              decimal: getNumberStyle().decimal,
              variables: new Set(Object.keys(processed.variables)),
              functions: new Set(Object.keys(processed.functions)),
            },
            (entry) => formatValue(entry),
          )
    const workPanelId = isOpen ? `np-work-${lineIndex}` : undefined
    decorations.push(
      Decoration.widget(
        end,
        (view, getPos) => {
          const answer = answerEl(
            shown,
            pos,
            isOpen,
            precision,
            result.type === "dataframe",
            answerMath,
            workPanelId,
            notice,
          )
          registerSourcePosition(answer, () => {
            const at = getPos()
            if (at === undefined) return undefined
            const resolved = view.state.doc.resolve(at)
            return resolved.depth ? resolved.before(1) : undefined
          })
          return answer
        },
        {
          side: 1,
          key: `r:${shown}:${isOpen}:${precision}`,
          ignoreSelection: true,
          sourceAnswer: shown,
          approximate: precision !== "unqualified",
        },
      ),
    )

    if (
      result.type === "plot" &&
      result.value &&
      typeof result.value === "object" &&
      (result.value as Record<string, unknown>).__custom_type === "plot"
    ) {
      const payload = result.value as PlotPayload
      decorations.push(
        Decoration.widget(end, () => inlinePlotEl(payload), {
          side: 2,
          key: `p:${widgetObjKey(payload)}`,
          ignoreSelection: true,
        }),
      )
    }

    if (isOpen) {
      const preview: DataFramePreview | undefined =
        result.type === "dataframe" ? (result.value as { preview?: DataFramePreview } | undefined)?.preview : undefined
      if (preview) {
        decorations.push(
          Decoration.widget(
            end,
            () => {
              const element = dataFramePreviewEl(preview, workPanelId)
              if (pos !== openedLine) element.classList.add("np-work-static")
              return element
            },
            { side: 2, key: `table:${widgetObjKey(preview)}`, ignoreSelection: true },
          ),
        )
        return
      }
      const scope = workScopes.at(lineIndex - 1)
      const work = explainLine(delocalize(text), scope?.variables ?? {}, scope?.functions ?? {}, result)
      if (work) {
        // The quiet "what changed" line only ever describes the settled
        // evaluation it was derived from — never a pending placeholder.
        const change = prev.pendingCalculation ? undefined : changes?.get(lineIndex)
        decorations.push(
          Decoration.widget(
            end,
            () => {
              const element = workEl(
                work,
                shown,
                {
                  decimal: getNumberStyle().decimal,
                  variables: new Set(Object.keys(processed.variables)),
                  functions: new Set(Object.keys(processed.functions)),
                },
                change,
                workPanelId,
              )
              if (pos !== openedLine) element.classList.add("np-work-static")
              return element
            },
            {
              side: 2,
              key: `w:${shown}:${text}:${widgetObjKey(work)}:${change ?? ""}`,
              ignoreSelection: true,
            },
          ),
        )
      }
    }
  })

  const snapshot = evaluation
    ? {
        text: allLines.join("\n"),
        decimal: getNumberStyle().decimal,
        variables: processed.variables,
        functions: processed.functions,
        lines,
        notes: symbolNotes(allLines, evaluation.scopes),
      }
    : undefined
  // Report after the transaction settles so React state updates are safe.
  if (evaluation && cache !== prev.cache)
    queueMicrotask(() =>
      options.onEvaluate({
        // The evaluated text itself: the saved copy lags behind typing, and
        // the graph must sample the same notebook these answers came from.
        text: allLines.join("\n"),
        variables: processed.variables as Record<string, unknown>,
        functions: processed.functions,
        lines,
      }),
    )

  return {
    decorations: DecorationSet.create(doc, decorations),
    cache,
    evaluation,
    snapshot,
    decimal: getNumberStyle().decimal,
    variables: processed.variables as Record<string, unknown>,
    functions: processed.functions,
    open: [...open],
    showAll: prev.showAll,
    inputEdit: prev.inputEdit,
    changes,
  }
}

/**
 * Names a typo could have meant. A misspelled *value* can only have meant a
 * value (variable, constant, unit); a misspelled *call* only a function.
 */
function lineSourceDecorations(
  node: PMNode,
  pos: number,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): Decoration[] {
  const decorations: Decoration[] = []
  const text = node.textContent
  const kind = lineKind(text)
  const from = pos + 1
  const lead = text.length - text.trimStart().length

  if (kind === "heading" || kind === "subheading" || kind === "note") {
    const trimmed = text.trimStart()
    const isBullet = kind === "note" && /^[-*]\s+\S/.test(trimmed)
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: isBullet ? "np-note np-note-bullet" : `np-${kind}`,
      }),
    )
    const marker = kind === "note" ? (trimmed.startsWith("//") ? 2 : 0) : kind === "heading" ? 2 : 3
    if (marker) {
      decorations.push(Decoration.inline(from + lead, from + lead + marker, { class: "np-marker" }))
    } else if (isBullet) {
      decorations.push(Decoration.inline(from + lead, from + lead + 1, { class: "np-bullet-marker" }))
    }
    return decorations
  }
  if (kind !== "math") return decorations

  const arrow = answerArrowIndex(text)
  const input = arrow === -1 ? text : text.slice(0, arrow)
  const code = codeMask(input)
  for (const m of sourceNumberTokens(input, getNumberStyle().decimal)) {
    const start = from + m.start
    decorations.push(
      Decoration.inline(start, start + m.text.length, { class: "np-num", "data-np-num": "" }, { sourceVisible: true }),
    )
  }
  const defined = definedNameSpan(input)
  for (const m of code.matchAll(IDENT_RE)) {
    const name = m[0]
    const isFn = functions[name] !== undefined || functions[name.toLowerCase()] !== undefined
    const isVar = !isFn && variables[name] !== undefined
    if (!isVar && !isFn) continue
    const start = from + m.index!
    decorations.push(
      Decoration.inline(
        start,
        start + name.length,
        { class: symbolClass(isFn, m.index === defined?.[0]), style: hueStyle(name) },
        { sourceVisible: true },
      ),
    )
  }
  if (arrow !== -1) {
    decorations.push(Decoration.inline(from + arrow, from + arrow + 2, { class: "np-arrow" }, { sourceVisible: true }))
  }
  return decorations
}

/**
 * Keystroke fast path: instead of rebuilding every line's decorations, map the
 * set forward and re-emit source decorations only for the paragraph(s) the edit
 * touched. Inert result/work/spark widgets survive untouched elsewhere; on the
 * edited line they survive only while the line still asks for them (the `=>`
 * arrow or math kind was not deleted). Returns null when the edit crosses a
 * fence or image boundary and the whole document must be rebuilt.
 */
export function patchSourceDecorations(tr: Transaction, prev: PluginState): DecorationSet | null {
  const mapped = prev.decorations.map(tr.mapping, tr.doc)

  // Touched ranges in new-document coordinates.
  const touched: [number, number][] = []
  for (const step of tr.steps) {
    step.getMap().forEach((_os, _oe, ns, ne) => touched.push([ns, Math.max(ne, ns + 1)]))
  }
  if (!touched.length) return mapped

  // Paragraphs overlapping the edit.
  const targets: { node: PMNode; pos: number; index: number }[] = []
  tr.doc.forEach((node, pos, index) => {
    const end = pos + node.nodeSize
    for (const [ts, te] of touched) {
      if (ts <= end && te >= pos) {
        targets.push({ node, pos, index })
        break
      }
    }
  })
  if (!targets.length) return mapped

  // Fence or image involvement re-shapes lines beyond the edit: rebuild fully.
  for (const { node } of targets) {
    const text = node.textContent
    if (text.includes("```") || isPictureLine(text)) return null
  }
  // Editing inside a fence, or shifting line indices across one, is structural.
  const allLines = docLines(tr.doc)
  const fenced = fencedLines(allLines)
  allLines.forEach((line, i) => isPictureLine(line) && fenced.add(i))
  if (fenced.size > 0) {
    if (tr.before.childCount !== tr.doc.childCount) return null
    for (const { index } of targets) if (fenced.has(index)) return null
  }

  let decorations = mapped

  const caretLine = tr.selection.empty && tr.selection.$from.depth >= 1 ? tr.selection.$from.index(0) : -1
  const caretOffset = tr.selection.empty && tr.selection.$from.depth >= 1 ? tr.selection.$from.parentOffset : undefined

  for (const { node, pos, index } of targets) {
    const end = pos + node.nodeSize
    const text = node.textContent
    const stillMath = lineKind(text) === "math"
    const hasArrow = answerArrowIndex(text) !== -1
    const delocalized = delocalize(text)
    const isPendingOp =
      sanitizePendingEditLine(delocalized, index, allLines, index === caretLine ? caretOffset : undefined) !==
      delocalized
    const existing = decorations.find(pos, end)
    const keep: Decoration[] = []
    for (const decoration of existing) {
      const key = decoration.spec.key as string | undefined
      if (!key || !/^(?:r:|w:|table:|p:|e:|s:)/.test(key)) continue // source decorations are re-emitted
      // Inert widgets survive only while the line still produces them.
      if (/^(?:r:|w:|table:|p:)/.test(key) ? hasArrow : key.startsWith("e:") ? stillMath && !isPendingOp : stillMath)
        keep.push(decoration)
    }
    const removal = existing.filter((d) => !keep.includes(d))
    if (removal.length) decorations = decorations.remove(removal)
    const fresh = lineSourceDecorations(node, pos, prev.variables, prev.functions)
    if (fresh.length) decorations = decorations.add(tr.doc, fresh)
  }
  return decorations
}
