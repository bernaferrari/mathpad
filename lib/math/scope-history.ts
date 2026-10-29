import type { CustomFunctionDefinition } from "./evaluator"

/** A one-item tuple deletes a binding; two items define it, even as undefined. */
export type VariableChange = [name: string] | [name: string, value: unknown]
export interface ScopeChange {
  variable?: VariableChange
  function?: [name: string, definition: CustomFunctionDefinition]
}
/** One small record per processed line, rather than every accumulated binding. */
export interface ScopeHistory { lines: ScopeChange[] }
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
    if (line < this.line) { this.line = -1; this.scope = this.empty() }
    while (this.line < line) {
      const change = this.history.lines[++this.line]
      if (change.variable) {
        const [name, value] = change.variable
        if (change.variable.length === 1) delete this.scope.variables[name]
        else this.scope.variables[name] = value
      }
      if (change.function) this.scope.functions[change.function[0]] = change.function[1]
    }
    return this.scope
  }

  private empty(): NotebookScope {
    return {variables: Object.create(null), functions: Object.create(null)}
  }
}

/** Work substitutes numeric values/quantities; full values stay in the worker. */
export function explanationScopes(history: ScopeHistory): ScopeHistory {
  return {lines: history.lines.map(change => {
    if (!change.variable || change.variable.length === 1) return change
    const [name, value] = change.variable
    const usable = typeof value === "number" || value && typeof value === "object" &&
      "__custom_type" in value && value.__custom_type === "quantity"
    // A non-scalar reassignment removes any earlier scalar from this projection.
    return usable ? change : {...change, variable: [name]}
  })}
}
