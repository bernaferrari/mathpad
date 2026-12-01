import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { closeHistory } from "@tiptap/pm/history"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
import { codeMask } from "@/lib/math/source"
import { getNumberStyle } from "@/lib/notebook/locale"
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

interface SnippetSlot { from: number; to: number }
interface SnippetSession { slots: SnippetSlot[]; index: number; linePos: number; end: number }

type Meta = { index: number } | { dismiss: true } | { hide: true } | { snippet: SnippetSession } | { clearSnippet: true }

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
  const variables: Record<string, unknown> = {...math?.variables}
  const functions = {...math?.functions}
  const caretLine = $pos.index(0)
  docLines(state.doc).slice(0, caretLine).forEach(source => {
    const assignment = source.match(/^\s*([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)\s*\S/)
    if (assignment && !Object.hasOwn(variables, assignment[1])) variables[assignment[1]] = undefined
    const fn = source.match(/^\s*([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![=>])/)
    if (fn && !Object.hasOwn(functions, fn[1])) functions[fn[1]] = {name: fn[1], params: fn[2].split(",").map(p => p.trim()), body: ""}
  })
  const user = userSuggestions(variables, functions)
  const items = searchSuggestions(word, user, { expectUnit: expectsUnit(lead) })
  if (items.length === 0) return null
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
      try { linePos = tr.doc.resolve(active.from).before(1) } catch { linePos = -1 }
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
function parenContext(view: EditorView, from: number, to: number): { line: string; offset: number } | null {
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

/**
 * ⌘/Ctrl+Enter: ask for the answer. Adds ` =>` to a math line that has none
 * and moves the caret to its end. A line that already has an answer is left
 * to the next binding, which unfolds its work.
 */
export function answerLine(view: EditorView) {
  const { $head } = view.state.selection
  if ($head.depth < 1) return false
  const line = $head.parent.textContent
  if (lineKind(line) !== "math" || answerArrowIndex(line) !== -1) return false
  const end = $head.end(1)
  const tr = view.state.tr
  const trailing = line.length - line.trimEnd().length
  tr.insertText(" =>", end - trailing, end)
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(end)))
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
      new Plugin<PluginState>({
        key: suggestPluginKey,
        state: {
          init: () => ({ active: null, dismissedFrom: null, snippet: null }),
          apply(tr, prev, _old, next) {
            const meta = tr.getMeta(suggestPluginKey) as Meta | undefined
            if (meta && "index" in meta && prev.active) {
              return { ...prev, active: { ...prev.active, index: meta.index } }
            }
            let dismissedFrom =
              prev.dismissedFrom === null ? null : tr.mapping.map(prev.dismissedFrom)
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
              try { lineStart = next.selection.$from.before(1) } catch { lineStart = -1 }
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
            if (text === "(" || text === ")") return handleMathParen(view, from, to, text)
            // A selected range under √ becomes a real square root; anything
            // else keeps the native Unicode input.
            if (text === "√" && from !== to) return wrapSquareRoot(view, from, to)
            return false
          },
          handleKeyDown(view, event) {
            if (event.isComposing || view.composing) return false
            if ((event.key === "(" || event.key === ")") && !event.metaKey && !event.ctrlKey && !event.altKey) {
              const { from, to } = view.state.selection
              if (handleMathParen(view, from, to, event.key)) return true
            }
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
              return answerLine(view)
            }
            if (event.key === "Backspace" && !event.metaKey && !event.altKey && !event.ctrlKey && deletePair(view)) return true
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
                  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(snippet.end, view.state.doc.content.size)))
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
