// Shared state of the math plugin: its key, options, plugin state and small helpers used by decorations and actions.

import type { Node as PMNode } from "@tiptap/pm/model"
import { PluginKey } from "@tiptap/pm/state"
import { DecorationSet } from "@tiptap/pm/view"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import type { NotebookEvaluation } from "@/lib/math/notebook.worker"
import { type ScopeHistory } from "@/lib/math/scope-history"
import { type NotebookSnapshot } from "@/lib/notebook/lines"
import { type DecimalMark } from "@/lib/notebook/locale"

/** A name's role: the one being defined on its line wears the accent; uses stay ink. */
export const symbolClass = (isFn: boolean, isDefinition: boolean) =>
  `${isFn ? "np-fn" : "np-var"}${isDefinition ? " np-def" : ""}`

export interface MathOptions {
  onEvaluate: (snapshot: NotebookSnapshot) => void
  /** Clicking a function's mini graph opens the full graph. Absent where no
   *  graph exists (the landing page): the spark renders as a static picture. */
  onOpenGraph?: (focus: import("@/lib/math/notebook.worker").GraphFocus) => void
}

export interface EvaluatedSnapshot extends NotebookSnapshot {
  text: string
  decimal: DecimalMark
}
/** Evidence of one plain numeric edit, kept until the recalculated answers settle. */
export interface InputEditEvidence {
  /** Line index of the edited textblock. */
  index: number
  /** The line as it was before the edit. */
  beforeLine: string
  /** The settled evaluation the edit started from. */
  beforeSnapshot: EvaluatedSnapshot
}

export interface PluginState {
  decorations: DecorationSet
  cache: ScopeHistory | null
  evaluation?: NotebookEvaluation
  snapshot?: EvaluatedSnapshot
  /** The last simple numeric input edit awaiting its settled comparison. */
  inputEdit?: InputEditEvidence
  /** Quiet "what changed" lines per line index, derived once results settle. */
  changes?: Map<number, string>
  /** Previous results remain visible but cannot be used while recalculating. */
  pendingCalculation?: boolean
  /** A numeric drag uses a bounded sampling cadence. */
  pendingScrub?: boolean
  decimal: DecimalMark
  /** Names defined in the notebook (read by the suggestions plugin). */
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  /** Start positions of lines whose work is unfolded. */
  open: number[]
  showAll: boolean
}

export type WorkMeta =
  | { evaluation: NotebookEvaluation }
  | { toggle: number }
  | { showAll: boolean }
  | { refresh: true }
  | { scrub: true; origin?: InputEditEvidence }

export const mathPluginKey = new PluginKey<PluginState>("mathpad")

export const IDENT_RE = /\b[a-zA-Z_]\w*\b/g

/**
 * Stable content hash for ProseMirror widget keys. Unlike WeakMap object
 * identity, this stays identical across worker postMessage clones and fresh
 * explainLine() allocations, so ProseMirror reuses DOM widgets across edits
 * without allocating a giant JSON string.
 */
export function widgetObjKey(obj: unknown): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  const mix = (n: number) => {
    h1 = Math.imul(h1 ^ n, 0x01000193)
    h2 = Math.imul(h2 ^ (n + 0x9e3779b9), 0x85ebca6b)
  }
  const mixStr = (s: string) => {
    mix(s.length)
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i))
  }
  let budget = 65536
  const visit = (v: unknown) => {
    if (--budget <= 0) return
    if (v === null) {
      mix(1)
      return
    }
    if (v === undefined) {
      mix(2)
      return
    }
    switch (typeof v) {
      case "boolean":
        mix(v ? 3 : 4)
        return
      case "number":
        mix(5)
        mixStr(Number.isNaN(v) ? "NaN" : String(v))
        return
      case "string":
        mix(6)
        mixStr(v)
        return
      case "object": {
        if (Array.isArray(v)) {
          mix(7)
          mix(v.length)
          for (let i = 0; i < v.length && budget > 0; i++) visit(v[i])
          return
        }
        mix(8)
        const rec = v as Record<string, unknown>
        for (const k of Object.keys(rec)) {
          if (budget <= 0) break
          mixStr(k)
          visit(rec[k])
        }
      }
    }
  }
  visit(obj)
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`
}

export function docLines(doc: PMNode): string[] {
  const lines: string[] = []
  doc.forEach((node) => lines.push(node.textContent))
  return lines
}

/** Toggle "show all work" from outside the editor (e.g. before printing). */
