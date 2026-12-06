import type { CustomFunctionDefinition } from "./evaluator"

import { applyVariableChange, type VariableChange } from "./bindings"
import { isCompactExact } from "./exact-value"
import { isWideInteger } from "./exact-scalar"
import { opaqueNumber } from "./numeric-recipe"
export interface ScopeChange {
  variable?: VariableChange
  function?: [name: string, definition: CustomFunctionDefinition]
}
/** One small record per processed line, rather than every accumulated binding. */
export interface ScopeHistory {
  lines: ScopeChange[]
}
/** The last line that wrote each name, from the same execution used by Values. */
export function definitionLines(history: ScopeHistory) {
  const variables = new Map<string, number>(),
    functions = new Map<string, number>()
  history.lines.forEach(({ variable, function: definition }, index) => {
    if (variable) variables.set(variable[0], index)
    if (definition) functions.set(definition[0], index)
  })
  return { variables, functions }
}

export interface NotebookScope {
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
}

/**
 * Increasing reads replay each change once; backwards reads start again.
 * Maps are borrowed views: consume before the next read, or clone to retain.
 */
export class ScopeReader {
  private line = -1
  private scope: NotebookScope = this.empty()
  constructor(private readonly history: ScopeHistory) {}

  at(line: number): NotebookScope | undefined {
    if (!Number.isInteger(line) || line < -1 || line >= this.history.lines.length) return undefined
    if (line < this.line) {
      this.line = -1
      this.scope = this.empty()
    }
    while (this.line < line) {
      const change = this.history.lines[++this.line]
      if (change.variable) applyVariableChange(this.scope.variables, change.variable)
      if (change.function) this.scope.functions[change.function[0]] = change.function[1]
    }
    return this.scope
  }

  private empty(): NotebookScope {
    return { variables: Object.create(null), functions: Object.create(null) }
  }
}

/** Work substitutes numeric values/quantities; full values stay in the worker. */
export function explanationScopes(history: ScopeHistory): ScopeHistory {
  return {
    lines: history.lines.map((change) => {
      if (!change.variable || change.variable.length === 1) return change
      const [name, value, exact] = change.variable
      const usable =
        typeof value === "number" ||
        isWideInteger(value) ||
        (value && typeof value === "object" && "__custom_type" in value && value.__custom_type === "quantity")
      // Leave very large exact values as named terms in the working.
      if (!usable) return { ...change, variable: [name] }
      if (exact?.kind === "recipe") return { ...change, variable: [name, value, opaqueNumber] }
      if (exact?.kind === "opaque") return change
      if (exact && !isCompactExact(exact)) return { ...change, variable: [name] }
      return change
    }),
  }
}
