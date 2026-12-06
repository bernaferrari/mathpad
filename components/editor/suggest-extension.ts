import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { closeHistory } from "@tiptap/pm/history"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
import { codeMask } from "@/lib/math/source"
import { getNumberStyle } from "@/lib/notebook/locale"
import { commentStart } from "@/lib/notebook/symbol-notes"
import { expectsUnit, searchSuggestions, userSuggestions, type Suggestion } from "@/lib/notebook/suggestions"
import { fencedLines } from "@/lib/notebook/diagrams"
import { docLines, mathPluginKey } from "./math-extension"

export interface SuggestState {
  /** Document range of the word being typed. */
  from: number
  to: number
  query: string
  items: Suggestion[]
  index: number
}

/** What the popup needs to render. */
export interface SuggestView {
  items: Suggestion[]
  index: number
  query: string
  /** Viewport coordinates of the word's start. */
  left: number
  top: number
  bottom: number
}

interface SnippetSlot {
  from: number
  to: number
}
interface SnippetSession {
  slots: SnippetSlot[]
  index: number
  linePos: number
  end: number
}

type Meta =
  | { index: number }
  | { dismiss: true }
  | { hide: true }
  | { snippet: SnippetSession }
  | { clearSnippet: true }

interface PluginState {
  active: SuggestState | null
  /** Start of a word the student dismissed with Esc — stay quiet for it. */
  dismissedFrom: number | null
  snippet: SnippetSession | null
}

/** Parse a `${1:placeholder}` template into plain text and placeholder offsets. */
export function parseSnippet(template: string): { text: string; slots: { start: number; end: number }[] } {
  const slots: { start: number; end: number; order: number }[] = []
  let text = ""
  const re = /\$\{(\d+):([^}]*)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(template)) !== null) {
    text += template.slice(last, m.index)
    const start = text.length
    text += m[2]
    slots.push({ start, end: text.length, order: Number(m[1]) })
    last = m.index + m[0].length
  }
  text += template.slice(last)
  slots.sort((a, b) => a.order - b.order)
  return { text, slots: slots.map(({ start, end }) => ({ start, end })) }
}

export const suggestPluginKey = new PluginKey<PluginState>("mathpad-suggest")

const WORD_BEFORE = /[A-Za-z_][A-Za-z0-9_]*$/

function compute(state: EditorState, dismissedFrom: number | null): SuggestState | null {
  const { selection } = state
  if (!selection.empty) return null
  const $pos = selection.$from
  const line = $pos.parent.textContent
  if (lineKind(line) !== "math") return null
  if ($pos.depth >= 1 && fencedLines(docLines(state.doc)).has($pos.index(0))) return null // inside a diagram
  const before = line.slice(0, $pos.parentOffset)
  const after = line.slice($pos.parentOffset)
  if (before.includes("=>")) return null // answers side
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return null // inside "text"
  if (/^\w/.test(after)) return null // caret is mid-word
  const word = before.match(WORD_BEFORE)?.[0]
  if (!word) return null
  const lead = before.slice(0, before.length - word.length)
  const from = $pos.pos - word.length
  if (from === dismissedFrom) return null

  const math = mathPluginKey.getState(state)
  const variables: Record<string, unknown> = { ...math?.variables }
  const functions = { ...math?.functions }
  const caretLine = $pos.index(0)
  docLines(state.doc)
    .slice(0, caretLine)
    .forEach((source) => {
      const assignment = source.match(/^\s*([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)\s*\S/)
      if (assignment && !Object.hasOwn(variables, assignment[1])) variables[assignment[1]] = undefined
      const fn = source.match(/^\s*([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![=>])/)
      if (fn && !Object.hasOwn(functions, fn[1]))
        functions[fn[1]] = { name: fn[1], params: fn[2].split(",").map((p) => p.trim()), body: "" }
    })
  const user = userSuggestions(variables, functions)
  const items = searchSuggestions(word, user, { expectUnit: expectsUnit(lead) })
  if (items.length === 0) return null
  // Editing a call that already exists (`f|(29)`): the name is whole and its
  // brackets are there, so there is nothing to complete.
  if (after.startsWith("(") && items.some((s) => s.label === word)) return null
  // The word is already exactly the only suggestion and accepting it would add
  // nothing: no popup.
  const only = items.length === 1 ? items[0] : null
  if (only && only.label === word && !only.snippet && !only.call) return null
  return { from, to: $pos.pos, query: word, items, index: 0 }
}

/** Replace the typed word with the suggestion; functions get `()` with the caret inside. */
export function acceptSuggestion(view: EditorView, index?: number) {
  const ps = suggestPluginKey.getState(view.state)
  const active = ps?.active
  if (!active) return false
  const item = active.items[index ?? active.index]
  if (!item) return false
  const nextChar = view.state.doc.textBetween(active.to, Math.min(active.to + 1, view.state.doc.content.size))
  if (item.snippet && nextChar !== "(") {
    // Separators follow the number style: in comma-decimal locales lists and
    // argument separators are `;`. The swap is one character for one, so the
    // slot offsets below never move — and the ${…} braces are template syntax,
    // never notebook interpolation.
    const localized = getNumberStyle().decimal === "," ? item.snippet.replace(/,/g, ";") : item.snippet
    const { text, slots } = parseSnippet(localized)
    const tr = view.state.tr.insertText(text, active.from, active.to)
    if (slots.length) {
      const first = slots[0]
      tr.setSelection(TextSelection.create(tr.doc, active.from + first.start, active.from + first.end))
      let linePos = -1
      try {
        linePos = tr.doc.resolve(active.from).before(1)
      } catch {
        linePos = -1
      }
      tr.setMeta(suggestPluginKey, {
        snippet: {
          slots: slots.map((s) => ({ from: active.from + s.start, to: active.from + s.end })),
          index: 0,
          linePos,
          end: active.from + text.length,
        },
      } satisfies Meta)
    }
    view.dispatch(tr)
    view.focus()
    return true
  }
  const addParens = item.call && item.label !== "today" && nextChar !== "("
  const text = addParens ? `${item.label}()` : item.label
  const tr = view.state.tr.insertText(text, active.from, active.to)
  const caret = active.from + item.label.length + (addParens ? 1 : 0)
  tr.setSelection(TextSelection.create(tr.doc, caret))
  view.dispatch(tr)
  view.focus()
  return true
}

/** Is this line offset in real code — not inside a quote, escape or comment? */
function inCode(line: string, offset: number): boolean {
  // The marker survives the mask exactly when it lands in code; inside an
  // unterminated string or a comment it is masked away with its surroundings.
  return codeMask(line.slice(0, offset) + "@").endsWith("@")
}

/**
 * Is this range a place where parenthesis editing applies? One textblock, a
 * math or blank line, in real code (never a quote, escape, comment or
 * diagram), before the answer arrow, outside any composition. Insert,
 * step-over and pair-delete all share this gate.
 */
export function parenContext(view: EditorView, from: number, to: number): { line: string; offset: number } | null {
  const { state } = view
  if (view.composing || from < 0 || to < from || to > state.doc.content.size) return null
  const $from = state.doc.resolve(from)
  if ($from.depth < 1) return null
  const $to = state.doc.resolve(to)
  if (!$from.sameParent($to)) return null
  const line = $from.parent.textContent
  const kind = lineKind(line)
  if (kind !== "math" && kind !== "blank") return null
  if (fencedLines(docLines(state.doc)).has($from.index(0))) return null
  const offset = $from.parentOffset
  const offsetTo = offset + (to - from)
  // Parentheses belong to the calculation, not its answer.
  const arrow = answerArrowIndex(line)
  if (arrow !== -1 && offsetTo > arrow) return null
  if (!inCode(line, offset) || (offsetTo !== offset && !inCode(line, offsetTo))) return null
  return { line, offset }
}

/**
 * Wrap a selection in one history step of its own — a single undo reverts
 * exactly the wrap, never the typing that came before it. The caret lands just
 * after the closing parenthesis so writing continues outside the group.
 */
function wrapSelection(view: EditorView, from: number, to: number, opening: string): boolean {
  const tr = closeHistory(view.state.tr.insertText(")", to, to).insertText(opening, from, from))
  tr.setSelection(TextSelection.create(tr.doc, to + opening.length + 1))
  view.dispatch(tr)
  return true
}

/** Wrap the selection as a square root: `9 + 16` becomes `sqrt(9 + 16)`. */
export function wrapSquareRoot(view: EditorView, from: number, to: number): boolean {
  if (from === to || !parenContext(view, from, to)) return false
  return wrapSelection(view, from, to, "sqrt(")
}

/**
 * Slots: a denominator or exponent that keeps what you type until → or `)`
 * leaves it. The source holds it as a bracket group, which the fraction or
 * power draws without its brackets. A slot opens only when it must (see
 * extendSlot); on leaving, one holding a single number or name goes back to
 * plain `x/2`.
 */
export const slotPluginKey = new PluginKey<number[]>("mathpad-slots")
type SlotMeta = { open: number } | { clear: true } | { set: number[] }

const SLOT_SIMPLE = /^\s*(?:-?\d+(?:[.,]\d+)?|[A-Za-z_\u0370-\u03FF][\w\u0370-\u03FF]*)\s*$/

/**
 * Where the term ending at `end` starts: names, numbers and balanced
 * brackets back to the nearest top-level operator or space. -1 when there
 * is no term there.
 */
function termStart(line: string, end: number): number {
  let i = end
  while (i > 0) {
    const ch = line[i - 1]
    if (ch === ")" || ch === "]") {
      let depth = 0
      let j = i - 1
      for (; j >= 0; j--) {
        if (line[j] === ")" || line[j] === "]") depth++
        else if ((line[j] === "(" || line[j] === "[") && --depth === 0) break
      }
      if (j < 0) return -1
      i = j
    } else if (/[\w.\u0370-\u03FF]/.test(ch)) i--
    else break
  }
  return i < end ? i : -1
}

/**
 * `(2x+4)/sin(x) - 3`: a `+` or `-` typed right after a compound denominator
 * or exponent (a call like `sin(x)`, a product like `2x`) means the term
 * continues — on paper it stays under the bar. The term is wrapped into a
 * slot at that moment, so nothing in the source changes for plain `1/2`,
 * `1/2+1/3` or `x^2+1`. Typing → or `)` leaves the slot.
 */
export function extendSlot(view: EditorView, from: number, to: number, text: string): boolean {
  if (from !== to || !"+-−".includes(text) || text.length !== 1) return false
  const ctx = parenContext(view, from, from)
  if (!ctx) return false
  const { line, offset } = ctx
  if (!/^(?:\s|[)\],;]|=>|$)/.test(line.slice(offset))) return false
  const spaces = line.slice(0, offset).match(/\s*$/)![0].length
  const end = offset - spaces
  const start = termStart(line, end)
  if (start <= 0) return false
  const op = line[start - 1]
  if (op !== "/" && op !== "^") return false
  const term = line.slice(start, end)
  // Only compound terms continue: a call `sin(x)` or a product `2x`.
  // A single name or number, or a group typed in brackets, is complete.
  const compound = /^[A-Za-z_]\w*\(/.test(term) || /^\d+(?:\.\d+)?[A-Za-z_(]/.test(term)
  if (!compound) return false
  const lineStart = from - offset
  const tr = view.state.tr.insertText("(", lineStart + start)
  const at = from + 1
  tr.insertText(`${text})`, at)
  tr.setSelection(TextSelection.create(tr.doc, at + text.length))
  tr.setMeta(slotPluginKey, { open: lineStart + start } satisfies SlotMeta)
  view.dispatch(tr)
  return true
}

/** The innermost open slot holding `pos`, with its closing bracket. */
function slotAt(state: EditorState, pos: number): { open: number; close: number } | null {
  let best: { open: number; close: number } | null = null
  for (const open of slotPluginKey.getState(state) ?? []) {
    const close = slotClose(state, open)
    if (close === null || pos <= open || pos > close) continue
    if (!best || open > best.open) best = { open, close }
  }
  return best
}

/**
 * Typing at the very end of a slot. An equation sign, the answer arrow or a
 * separator never belongs in a denominator or exponent, so they step out
 * first; `+`, `-` and a space step out of a slot holding a single number or
 * name — `1/2+1/3` and `x^2+1` mean what a fast typist means, while
 * `(2x+4)/sin(x) - 3` keeps its `- 3` below the bar.
 */
export function exitSlotFor(view: EditorView, from: number, to: number, text: string): boolean {
  if (from !== to || text.length !== 1) return false
  const slot = slotAt(view.state, from)
  if (!slot || from !== slot.close) return false
  const inner = view.state.doc.textBetween(slot.open + 1, slot.close)
  if (!inner.trim()) return false
  const always = "=<>,;".includes(text)
  const simple = "+-− ".includes(text) && SLOT_SIMPLE.test(inner)
  if (!always && !simple) return false
  // A space typed just before leaving belongs outside: `- 3 )=>` becomes `- 3) =>`.
  const trailing = inner.match(/\s+$/)?.[0] ?? ""
  let tr = view.state.tr
  if (trailing) tr = tr.delete(slot.close - trailing.length, slot.close)
  const after = tr.mapping.map(slot.close + 1)
  tr.insertText(trailing + text, after)
  tr.setSelection(TextSelection.create(tr.doc, after + trailing.length + text.length))
  view.dispatch(tr)
  return true
}

/**
 * `(` typed first in an empty slot: the student is grouping by hand, so the
 * slot's own brackets become theirs — one pair, never `^((n+1))`.
 */
export function adoptSlotBrackets(view: EditorView, from: number, to: number, text: string): boolean {
  if (text !== "(" || from !== to) return false
  const slot = slotAt(view.state, from)
  if (!slot || slot.close !== slot.open + 1 || from !== slot.close) return false
  const remaining = (slotPluginKey.getState(view.state) ?? []).filter((pos) => pos !== slot.open)
  view.dispatch(view.state.tr.setMeta(slotPluginKey, { set: remaining } satisfies SlotMeta))
  return true
}

/** Enter inside a slot steps out of every slot first: a line never splits a bracket pair. */
export function leaveSlotsForEnter(view: EditorView): void {
  let slot = slotAt(view.state, view.state.selection.head)
  if (!slot || !view.state.selection.empty) return
  let target = slot.close + 1
  while ((slot = slotAt(view.state, target))) target = slot.close + 1
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
}

/** Backspace in an empty slot takes back the whole `/()` or `^()` it opened. */
export function deleteEmptySlot(view: EditorView): boolean {
  const { selection, doc } = view.state
  if (!selection.empty) return false
  const slot = slotAt(view.state, selection.head)
  if (!slot || slot.close !== slot.open + 1 || selection.head !== slot.close) return false
  const op = doc.textBetween(slot.open - 1, slot.open)
  if (op !== "/" && op !== "^") return false
  view.dispatch(view.state.tr.delete(slot.open - 1, slot.close + 1))
  return true
}

/** Where the `)` matching the `(` at `open` sits, inside the same line. */
function slotClose(state: EditorState, open: number): number | null {
  const $open = state.doc.resolve(open)
  if ($open.depth < 1) return null
  const line = $open.parent.textContent
  const start = $open.start()
  const at = open - start
  if (line[at] !== "(") return null
  let depth = 0
  for (let i = at; i < line.length; i++) {
    if (line[i] === "(") depth++
    else if (line[i] === ")" && --depth === 0) return start + i
  }
  return null
}

function slotPlugin() {
  return new Plugin<number[]>({
    key: slotPluginKey,
    state: {
      init: () => [],
      apply(tr, slots) {
        const meta = tr.getMeta(slotPluginKey) as SlotMeta | undefined
        if (meta && "clear" in meta) return []
        if (meta && "set" in meta) return meta.set
        const mapped = slots
          .map((pos) => tr.mapping.mapResult(pos, 1))
          .filter((r) => !r.deleted)
          .map((r) => r.pos)
        return meta && "open" in meta ? [...mapped, meta.open] : mapped
      },
    },
    appendTransaction(_trs, _old, state) {
      const slots = slotPluginKey.getState(state) ?? []
      if (!slots.length) return null
      const head = state.selection.head
      let tr = state.tr
      let changed = false
      const keep: number[] = []
      // Right to left, so unwrapping one slot never shifts another.
      for (const open of [...slots].sort((a, b) => b - a)) {
        const close = slotClose(state, open)
        if (close === null) continue
        if (head > open && head <= close) {
          keep.push(open)
          continue
        }
        const inner = state.doc.textBetween(open + 1, close)
        const next = state.doc.textBetween(close + 1, Math.min(close + 2, state.doc.resolve(close).end()))
        // `1/(2)x` must not become `1/2x`: only unwrap before a clear boundary.
        if (SLOT_SIMPLE.test(inner) && !/^[\w(.]/.test(next)) {
          tr = tr.delete(close, close + 1).delete(open, open + 1)
          changed = true
        }
      }
      if (!changed && keep.length === slots.length) return null
      // The slots the caret is still inside stay open, at their mapped positions.
      tr.setMeta(slotPluginKey, { set: keep.map((pos) => tr.mapping.map(pos)) } satisfies SlotMeta)
      if (!changed) tr.setMeta("addToHistory", false)
      return tr
    },
  })
}

/** Keyboard and toolbar share wrapping, pairing and stepping over an existing closer. */
export function handleMathParen(view: EditorView, from: number, to: number, text: string): boolean {
  if (text !== "(" && text !== ")") return false
  const ctx = parenContext(view, from, to)
  if (!ctx) return false
  const { state } = view
  const offFrom = ctx.offset

  if (text === "(") {
    if (from !== to) {
      return wrapSelection(view, from, to, "(")
    }
    // Auto-close when nothing but space or a closer follows — or the line is blank.
    const after = ctx.line.slice(offFrom)
    if (after && !/^[\s),\];]/.test(after)) return false
    const tr = view.state.tr.insertText("()", from, from)
    tr.setSelection(TextSelection.create(tr.doc, from + 1))
    view.dispatch(tr)
    return true
  }
  // ")" — step over the closer that is already there, without an undo step.
  if (from === to && state.doc.textBetween(from, Math.min(from + 1, state.doc.content.size)) === ")") {
    const tr = state.tr.setSelection(TextSelection.create(state.doc, from + 1))
    tr.setMeta("addToHistory", false)
    view.dispatch(tr)
    return true
  }
  return false
}

function answerPosition(state: EditorState, finishedOnly = false): number | null {
  const { $head } = state.selection
  if ($head.depth < 1) return null
  const line = $head.parent.textContent
  if (lineKind(line) !== "math" || answerArrowIndex(line) !== -1) return null
  const comment = commentStart(line)
  const expression = line.slice(0, comment < 0 ? line.length : comment).trimEnd()
  if (!expression.trim() || (finishedOnly && /[+*/^=<>(,;[-]$/.test(expression))) return null
  if (fencedLines(docLines(state.doc)).has($head.index(0))) return null
  return $head.start(1) + expression.length
}

export function canAnswerLine(state: EditorState): boolean {
  return answerPosition(state, true) !== null
}

/** Add the answer marker to the calculation under the caret. */
export function answerLine(view: EditorView) {
  if (view.composing) return false
  const at = answerPosition(view.state)
  if (at === null) return false
  const tr = closeHistory(view.state.tr).insertText(" =>", at, at)
  tr.setSelection(TextSelection.create(tr.doc, at + 3))
  view.dispatch(tr.scrollIntoView())
  return true
}

/** Backspace between an empty pair "(|)" removes both. */
function deletePair(view: EditorView) {
  const { selection, doc } = view.state
  if (!selection.empty) return false
  const { from } = selection
  if (from < 1 || from + 1 > doc.content.size) return false
  if (doc.textBetween(from - 1, from + 1) !== "()") return false
  if (!parenContext(view, from, from)) return false
  view.dispatch(view.state.tr.delete(from - 1, from + 1))
  return true
}

interface Options {
  onChange: (view: SuggestView | null) => void
}

export const SuggestExtension = Extension.create<Options>({
  name: "mathpad-suggest",
  // After the math plugin (needs its names), before TipTap's Enter/Tab keymaps.
  priority: 1000,

  addOptions() {
    return { onChange: () => {} }
  },

  addProseMirrorPlugins() {
    const options = this.options
    return [
      slotPlugin(),
      new Plugin<PluginState>({
        key: suggestPluginKey,
        state: {
          init: () => ({ active: null, dismissedFrom: null, snippet: null }),
          apply(tr, prev, _old, next) {
            const meta = tr.getMeta(suggestPluginKey) as Meta | undefined
            if (meta && "index" in meta && prev.active) {
              return { ...prev, active: { ...prev.active, index: meta.index } }
            }
            let dismissedFrom = prev.dismissedFrom === null ? null : tr.mapping.map(prev.dismissedFrom)
            if (meta && "dismiss" in meta) {
              return { active: null, dismissedFrom: prev.active?.from ?? null, snippet: null }
            }
            if (meta && "hide" in meta) {
              return { active: null, dismissedFrom: prev.dismissedFrom, snippet: prev.snippet }
            }
            // Snippet session lifecycle.
            let snippet: SnippetSession | null = null
            if (meta && "snippet" in meta) {
              snippet = meta.snippet
            } else if (meta && "clearSnippet" in meta) {
              snippet = null
            } else if (prev.snippet) {
              const mapped: SnippetSession = {
                slots: prev.snippet.slots.map((s) => ({
                  from: tr.mapping.map(s.from, -1),
                  to: tr.mapping.map(s.to, 1),
                })),
                index: prev.snippet.index,
                linePos: tr.mapping.map(prev.snippet.linePos, -1),
                end: tr.mapping.map(prev.snippet.end, 1),
              }
              let lineStart = -1
              try {
                lineStart = next.selection.$from.before(1)
              } catch {
                lineStart = -1
              }
              const caretInTemplate = next.selection.from >= mapped.slots[0].from && next.selection.to <= mapped.end
              snippet = lineStart === mapped.linePos && caretInTemplate ? mapped : null
            }
            const active = compute(next, dismissedFrom)
            // A new word clears the dismissal.
            if (!active && dismissedFrom !== null) {
              const word = next.selection.$from.parent.textContent
                .slice(0, next.selection.$from.parentOffset)
                .match(WORD_BEFORE)
              if (!word) dismissedFrom = null
            }
            return { active, dismissedFrom, snippet }
          },
        },
        props: {
          handleDOMEvents: {
            blur: (view) => {
              // Re-run the view update; hasFocus() is now false, so the popup hides.
              setTimeout(() => {
                if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta("addToHistory", false))
              })
              return false
            },
          },
          // Brackets come in pairs: "(" adds its ")", and typing ")" right
          // before a ")" steps over it.
          handleTextInput(view, from, to, text) {
            if (view.composing) return false
            if (text === "(" || text === ")") {
              if (adoptSlotBrackets(view, from, to, text)) return true
              return handleMathParen(view, from, to, text)
            }
            if (exitSlotFor(view, from, to, text) || adoptSlotBrackets(view, from, to, text)) return true
            if (extendSlot(view, from, to, text)) return true
            // A selected range under √ becomes a real square root; anything
            // else keeps the native Unicode input.
            if (text === "√" && from !== to) return wrapSquareRoot(view, from, to)
            return false
          },
          handleKeyDown(view, event) {
            if (event.isComposing || view.composing) return false
            if ((event.key === "(" || event.key === ")") && !event.metaKey && !event.ctrlKey && !event.altKey) {
              const { from, to } = view.state.selection
              if (adoptSlotBrackets(view, from, to, event.key)) return true
              if (handleMathParen(view, from, to, event.key)) return true
            }
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
              return answerLine(view)
            }
            // Home/End go to the line's real start and end. The browser's own
            // movement stops at the first *visible* source character, which on
            // a drawn line is the answer arrow (the formula's source sits
            // collapsed under its notation).
            if ((event.key === "Home" || event.key === "End") && !event.metaKey && !event.ctrlKey && !event.altKey) {
              const { selection, doc } = view.state
              const $head = doc.resolve(selection.head)
              if ($head.depth >= 1 && $head.parent.isTextblock) {
                const target = event.key === "Home" ? $head.start() : $head.end()
                const anchor = event.shiftKey ? selection.anchor : target
                view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, anchor, target)).scrollIntoView())
                return true
              }
            }
            if (
              event.key === "Backspace" &&
              !event.metaKey &&
              !event.altKey &&
              !event.ctrlKey &&
              (deleteEmptySlot(view) || deletePair(view))
            )
              return true
            // Enter never splits a slot's brackets across two lines.
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.altKey &&
              !suggestPluginKey.getState(view.state)?.active
            )
              leaveSlotsForEnter(view)
            const ps = suggestPluginKey.getState(view.state)
            const active = ps?.active
            if (!active && ps?.snippet) {
              const snippet = ps.snippet
              if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing) {
                const nextIdx = event.shiftKey ? snippet.index - 1 : snippet.index + 1
                if (nextIdx >= 0 && nextIdx < snippet.slots.length) {
                  event.preventDefault()
                  const slot = snippet.slots[nextIdx]
                  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, slot.from, slot.to))
                  tr.setMeta(suggestPluginKey, { snippet: { ...snippet, index: nextIdx } } satisfies Meta)
                  view.dispatch(tr)
                  return true
                }
                if (!event.shiftKey && nextIdx >= snippet.slots.length) {
                  event.preventDefault()
                  // Past the last slot: land at the very end of the template —
                  // both matrix closers included — and end the session.
                  const tr = view.state.tr.setSelection(
                    TextSelection.create(view.state.doc, Math.min(snippet.end, view.state.doc.content.size)),
                  )
                  tr.setMeta(suggestPluginKey, { clearSnippet: true } satisfies Meta)
                  view.dispatch(tr)
                  return true
                }
                return false
              }
              if (event.key === "Escape") {
                event.preventDefault()
                view.dispatch(view.state.tr.setMeta(suggestPluginKey, { clearSnippet: true } satisfies Meta))
                return true
              }
            }
            if (!active) return false
            const n = active.items.length
            const move = (index: number) => {
              view.dispatch(view.state.tr.setMeta(suggestPluginKey, { index } satisfies Meta))
              return true
            }
            // Alt+1..6 picks a suggestion directly without clashing with Cmd+1 browser tabs.
            if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
              const digit = event.code.match(/^Digit([1-9])$/)?.[1]
              if (digit) {
                const pickIndex = Number(digit) - 1
                if (pickIndex < n) {
                  event.preventDefault()
                  return acceptSuggestion(view, pickIndex)
                }
              }
            }
            switch (event.key) {
              case "ArrowDown":
                return move((active.index + 1) % n)
              case "ArrowUp":
                return move((active.index - 1 + n) % n)
              case "Enter":
                if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
                // The word is already whole (`min`): Enter starts a new line.
                // Tab still adds the brackets.
                if (active.items[active.index]?.label === active.query) return false
                return acceptSuggestion(view)
              case "Tab":
                if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
                return acceptSuggestion(view)
              case "Escape":
                view.dispatch(view.state.tr.setMeta(suggestPluginKey, { dismiss: true } satisfies Meta))
                return true
            }
            return false
          },
        },
        view: () => {
          // Only tell React when what's shown changes — the view updates often.
          let last = ""
          const emit = (next: SuggestView | null) => {
            const key = next
              ? `${next.query}|${next.index}|${next.left}|${next.top}|${next.items.map((i) => i.kind + i.label).join(",")}`
              : ""
            if (key === last) return
            last = key
            options.onChange(next)
          }
          // Screen readers: a multi-line textbox with list autocomplete; the
          // highlighted suggestion is its active descendant. (aria-expanded
          // isn't valid on a textbox, so the list's presence is aria-controls.)
          const aria = (view: EditorView, active: SuggestState | null) => {
            const dom = view.dom
            dom.setAttribute("role", "textbox")
            dom.setAttribute("aria-multiline", "true")
            dom.setAttribute("aria-autocomplete", "list")
            if (active) {
              dom.setAttribute("aria-controls", "np-suggest-list")
              dom.setAttribute("aria-activedescendant", `np-suggest-${active.index}`)
            } else {
              dom.removeAttribute("aria-controls")
              dom.removeAttribute("aria-activedescendant")
            }
          }
          return {
            update(view) {
              const active = suggestPluginKey.getState(view.state)?.active
              aria(view, active && view.hasFocus() ? active : null)
              if (!active || !view.hasFocus()) return emit(null)
              const coords = view.coordsAtPos(active.from)
              emit({
                items: active.items,
                index: active.index,
                query: active.query,
                left: coords.left,
                top: coords.top,
                bottom: coords.bottom,
              })
            },
            destroy() {
              emit(null)
            },
          }
        },
      }),
    ]
  },
})
