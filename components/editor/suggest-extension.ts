import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import type { EditorView } from "@tiptap/pm/view"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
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

type Meta = { index: number } | { dismiss: true }

interface PluginState {
  active: SuggestState | null
  /** Start of a word the student dismissed with Esc — stay quiet for it. */
  dismissedFrom: number | null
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
  const addParens = item.call && item.label !== "today" && nextChar !== "("
  const text = addParens ? `${item.label}()` : item.label
  const tr = view.state.tr.insertText(text, active.from, active.to)
  const caret = active.from + item.label.length + (addParens ? 1 : 0)
  tr.setSelection(TextSelection.create(tr.doc, caret))
  view.dispatch(tr)
  view.focus()
  return true
}

function stepOverParen(view: EditorView) {
  const { from } = view.state.selection
  const next = view.state.doc.textBetween(from, Math.min(from + 1, view.state.doc.content.size))
  if (next !== ")") return false
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from + 1)))
  return true
}

/** Type "(" → "()" with the caret inside, when nothing follows the caret but space or a closer. */
function autoClose(view: EditorView, at: number) {
  const $pos = view.state.doc.resolve(at)
  const line = $pos.parent.textContent
  if (lineKind(line) !== "math") return false
  const after = line.slice($pos.parentOffset)
  if (after && !/^[\s),\];]/.test(after)) return false
  const before = line.slice(0, $pos.parentOffset)
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return false // inside "text"
  const tr = view.state.tr.insertText("()", at, at)
  tr.setSelection(TextSelection.create(tr.doc, at + 1))
  view.dispatch(tr)
  return true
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
          init: () => ({ active: null, dismissedFrom: null }),
          apply(tr, prev, _old, next) {
            const meta = tr.getMeta(suggestPluginKey) as Meta | undefined
            if (meta && "index" in meta && prev.active) {
              return { ...prev, active: { ...prev.active, index: meta.index } }
            }
            let dismissedFrom =
              prev.dismissedFrom === null ? null : tr.mapping.map(prev.dismissedFrom)
            if (meta && "dismiss" in meta) {
              return { active: null, dismissedFrom: prev.active?.from ?? null }
            }
            const active = compute(next, dismissedFrom)
            // A new word clears the dismissal.
            if (!active && dismissedFrom !== null) {
              const word = next.selection.$from.parent.textContent
                .slice(0, next.selection.$from.parentOffset)
                .match(WORD_BEFORE)
              if (!word) dismissedFrom = null
            }
            return { active, dismissedFrom }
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
            if (text === ")" && from === to) return stepOverParen(view)
            if (text === "(" && from === to) return autoClose(view, from)
            return false
          },
          handleKeyDown(view, event) {
            if (event.key === ")" && view.state.selection.empty && stepOverParen(view)) return true
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
              return answerLine(view)
            }
            if (event.key === "Backspace" && !event.metaKey && !event.altKey && !event.ctrlKey && deletePair(view)) return true
            const active = suggestPluginKey.getState(view.state)?.active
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
