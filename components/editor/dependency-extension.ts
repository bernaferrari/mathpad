import { definitionLines } from "@/lib/math/scope-history"
import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { codeMask } from "@/lib/math/source"
import { fencedLines } from "@/lib/notebook/diagrams"
import { answerArrowIndex, lineKind } from "@/lib/notebook/lines"
import { docLines, mathPluginKey } from "./math-extension"

/*
 * Variable & function dependency highlighting:
 * - Hovering a value in the Values panel highlights where it is defined and
 *   every line that references it.
 * - Clicking a value jumps directly to its definition line.
 * - Placing the caret on a defined variable/function name highlights every
 *   occurrence, like a code editor's occurrence highlighting.
 */

interface DepState {
  /** Symbol pinned by hovering an entry in the Values side panel. */
  external: string | null
  decorations: DecorationSet
  activeSymbol: string | null
  mathRef: unknown
}

type DepMeta = { symbol: string | null }

export const dependencyPluginKey = new PluginKey<DepState>("mathpad-deps")

export function setHighlightedSymbol(view: EditorView, symbol: string | null) {
  const prev = dependencyPluginKey.getState(view.state)?.external ?? null
  if (prev === symbol) return
  view.dispatch(view.state.tr.setMeta(dependencyPluginKey, { symbol } satisfies DepMeta))
}

const ASSIGN_RE = /^\s*([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)/
const FN_DEF_RE = /^\s*([a-zA-Z_]\w*)\s*\([^)]*\)\s*=(?![=>])/

function lineDefines(text: string): string | null {
  const fn = text.match(FN_DEF_RE)
  if (fn) return fn[1]
  const assign = text.match(ASSIGN_RE)
  if (assign) return assign[1]
  return null
}

/** Jump the caret to the line that defines `symbol` and scroll it into view. */
export function focusSymbol(view: EditorView, symbol: string, kind: "variables" | "functions"): boolean {
  const math = mathPluginKey.getState(view.state)
  if (!math?.snapshot || !math.evaluation) return false
  const definitions = definitionLines(math.evaluation.scopes)
  const index = definitions[kind].get(kind === "functions" ? symbol.toLowerCase() : symbol)
  if (index === undefined) return false
  let foundPos = 0
  view.state.doc.forEach((node, pos, line) => {
    if (line === index) foundPos = pos + 1 + node.textContent.length
  })
  if (!foundPos) return false
  const tr = view.state.tr
    .setSelection(TextSelection.create(view.state.doc, foundPos))
    .scrollIntoView()
  view.dispatch(tr)
  view.focus()
  return true
}

function symbolAtCaret(state: EditorState, known: Set<string>): string | null {
  if (!state.selection.empty) return null
  const { $from } = state.selection
  if ($from.depth < 1) return null
  const line = $from.parent.textContent
  if (lineKind(line) !== "math") return null
  const offset = $from.parentOffset
  const left = line.slice(0, offset).match(/[a-zA-Z_]\w*$/)?.[0] ?? ""
  const right = line.slice(offset).match(/^\w*/)?.[0] ?? ""
  const word = left + right
  if (!word || !/^[a-zA-Z_]\w*$/.test(word)) return null
  if (known.has(word)) return word
  if (known.has(word.toLowerCase())) return word.toLowerCase()
  return null
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

interface TraceMatch {
  pos: number
  role: "def" | "ref"
  /** Absolute document ranges of the symbol's tokens in the line's source text. */
  tokens: { from: number; to: number; def: boolean }[]
}

interface Trace {
  symbol: string
  matches: TraceMatch[]
}

const traceCache = new WeakMap<EditorState, Trace | null>()

function trace(state: EditorState): Trace | null {
  if (traceCache.has(state)) return traceCache.get(state)!
  const result = computeTrace(state)
  traceCache.set(state, result)
  return result
}

function knownSymbols(math: { variables: Record<string, unknown>; functions: Record<string, { name: string }> }): Set<string> {
  return new Set<string>([
    ...Object.keys(math.variables),
    ...Object.keys(math.functions),
    ...Object.values(math.functions).map((f) => f.name),
  ])
}

function computeTrace(state: EditorState, externalOverride?: string | null): Trace | null {
  const dep = dependencyPluginKey.getState(state)
  const math = mathPluginKey.getState(state)
  if (!math) return null

  const known = knownSymbols(math)

  const external = externalOverride !== undefined ? externalOverride : dep?.external ?? null
  const active = external ?? symbolAtCaret(state, known)
  if (!active) return null

  const lines = docLines(state.doc)
  const fenced = fencedLines(lines)
  const identRe = new RegExp(`\\b${escapeRe(active)}\\b`, "g")
  const interpRe = new RegExp(`\\$\\{${escapeRe(active)}\\}`, "g")

  const matches: TraceMatch[] = []

  state.doc.forEach((node, pos, index) => {
    if (fenced.has(index)) return
    const text = node.textContent
    const start = pos + 1
    const kind = lineKind(text)
    if (kind === "note") {
      const tokens = [...text.matchAll(interpRe)].map((m) => ({
        from: start + m.index!,
        to: start + m.index! + m[0].length,
        def: false,
      }))
      if (tokens.length) matches.push({ pos, role: "ref", tokens })
      return
    }
    if (kind !== "math") return
    const arrow = answerArrowIndex(text)
    const input = arrow === -1 ? text : text.slice(0, arrow)
    const tokens: TraceMatch["tokens"] = []
    const def = lineDefines(input)
    const isDef = !!def && (def === active || def.toLowerCase() === active.toLowerCase())
    let defEnd = -1
    if (isDef) {
      const at = input.search(/\S/)
      defEnd = at + def.length
      tokens.push({ from: start + at, to: start + defEnd, def: true })
    }
    for (const m of codeMask(input).matchAll(identRe)) {
      if (m.index! < defEnd) continue
      tokens.push({ from: start + m.index!, to: start + m.index! + m[0].length, def: false })
    }
    if (isDef) matches.push({ pos, role: "def", tokens })
    else if (tokens.length) matches.push({ pos, role: "ref", tokens })
  })

  if (matches.length === 0) return null
  return { symbol: active, matches }
}

function decorationsFromTrace(state: EditorState, t: Trace | null): DecorationSet {
  if (!t) return DecorationSet.empty
  return DecorationSet.create(
    state.doc,
    t.matches.flatMap((m) =>
      m.tokens.map((tok) => Decoration.inline(tok.from, tok.to, { class: tok.def ? "np-dep-def" : "np-dep-ref" })),
    ),
  )
}

function buildDepState(state: EditorState, external: string | null): DepState {
  const t = computeTrace(state, external)
  return {
    external,
    decorations: decorationsFromTrace(state, t),
    activeSymbol: t?.symbol ?? null,
    mathRef: mathPluginKey.getState(state),
  }
}

function activeSymbolFor(state: EditorState, external: string | null): string | null {
  if (external) return external
  const math = mathPluginKey.getState(state)
  if (!math) return null
  return symbolAtCaret(state, knownSymbols(math))
}

/** Typeset lines are widgets, so their symbol tokens are marked directly in the DOM. */
function markTypeset(view: EditorView, marked: Element[]) {
  for (const el of marked) el.classList.remove("np-dep-def", "np-dep-ref")
  marked.length = 0
  const t = trace(view.state)
  if (!t) return
  const symbol = t.symbol.toLowerCase()
  for (const m of t.matches) {
    const line = view.nodeDOM(m.pos)
    if (!(line instanceof HTMLElement)) continue
    let first = m.role === "def"
    for (const el of line.querySelectorAll<HTMLElement>(".np-typeset [data-np-name]")) {
      if (el.dataset.npName?.toLowerCase() !== symbol) continue
      el.classList.add(first ? "np-dep-def" : "np-dep-ref")
      first = false
      marked.push(el)
    }
  }
}

export const DependencyExtension = Extension.create({
  name: "mathpad-deps",
  priority: 1030,

  addProseMirrorPlugins() {
    return [
      new Plugin<DepState>({
        key: dependencyPluginKey,
        state: {
          init: (_config, state) => buildDepState(state, null),
          apply(tr, prev, oldState, newState) {
            const meta = tr.getMeta(dependencyPluginKey) as DepMeta | undefined
            const external = meta ? meta.symbol : prev.external
            const math = mathPluginKey.getState(newState)
            const mathSame = mathPluginKey.getState(oldState) === math
            if (!tr.docChanged && !meta && mathSame) {
              const next = activeSymbolFor(newState, external)
              if (next === prev.activeSymbol) {
                // Caret moves that don't change the highlighted symbol do zero work.
                return { ...prev, external }
              }
            }
            if (!tr.docChanged && !tr.selectionSet && !meta && mathSame) return { ...prev, external }
            return buildDepState(newState, external)
          },
        },
        props: {
          decorations(state) {
            return dependencyPluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
        },
        view(view) {
          const marked: Element[] = []
          // Highlights follow the caret only while you're editing; a symbol
          // hovered in the Values panel shows even when the editor isn't focused.
          const fromPanel = (v: EditorView) =>
            v.dom.classList.toggle("np-dep-from-panel", Boolean(dependencyPluginKey.getState(v.state)?.external))
          markTypeset(view, marked)
          fromPanel(view)
          return {
            update: (v) => { markTypeset(v, marked); fromPanel(v) },
            destroy: () => {
              for (const el of marked) el.classList.remove("np-dep-def", "np-dep-ref")
            },
          }
        },
      }),
    ]
  },
})
