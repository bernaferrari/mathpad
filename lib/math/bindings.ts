import type { ExactValue } from "./exact-value"
import type { ScalarMetadata } from "./numeric-recipe"

export type Bindings = Record<string, unknown>

export type VariableChange = [name: string] | [name: string, value: unknown, metadata?: ScalarMetadata]

// Keep the numeric values that callers already use. Exact values belong
// to the binding that produced them, never to a rounded number in isolation.
const metadataByScope = new WeakMap<Bindings, Map<string, { value: unknown; metadata: ScalarMetadata }>>()

const parents = new WeakMap<Bindings, Bindings>()

/** Layers owned by the evaluator never expose JavaScript's inherited properties. */
export function childBindings(parent: Bindings, names: readonly string[], values: readonly unknown[]): Bindings {
  const local: Bindings = Object.create(null)
  for (let i = 0; i < names.length; i++) {
    const value = values[i]
    // These arguments came through numerical evaluation. An integer-looking
    // double can still be the rounded value of a noninteger expression.
    if (typeof value === "number") applyVariableChange(local, [names[i], value, { kind: "opaque" }])
    else local[names[i]] = value
  }
  parents.set(local, parent)
  return local
}

export function readBinding(scope: Bindings | undefined, name: string): unknown {
  for (let layer = scope; layer; layer = parents.get(layer)) {
    if (Object.hasOwn(layer, name)) return layer[name]
  }
}

/** Defined by a notebook line, rather than bound as a function parameter or solve target. */
export function isNotebookBinding(scope: Bindings | undefined, name: string): boolean {
  for (let layer = scope; layer; layer = parents.get(layer)) {
    if (Object.hasOwn(layer, name)) return !parents.has(layer)
  }
  return false
}

export function ownMetadata(scope: Bindings, name: string): ScalarMetadata | undefined {
  const entry = metadataByScope.get(scope)?.get(name)
  return entry && Object.is(scope[name], entry.value) ? entry.metadata : undefined
}

export function readMetadata(scope: Bindings, name: string): ScalarMetadata | undefined {
  for (let layer: Bindings | undefined = scope; layer; layer = parents.get(layer)) {
    if (Object.hasOwn(layer, name)) return ownMetadata(layer, name)
  }
}

export function readExact(scope: Bindings, name: string): ExactValue | undefined {
  const metadata = readMetadata(scope, name)
  if (metadata?.kind === "fraction" || metadata?.kind === "symbolic") return metadata
}

export function copyBindings(scope: Bindings): Bindings {
  const copy: Bindings = Object.assign(Object.create(null), scope)
  const exact = metadataByScope.get(scope)
  if (exact?.size) metadataByScope.set(copy, new Map(exact))
  return copy
}

export function applyVariableChange(scope: Bindings, change: VariableChange) {
  const [name, value, metadata] = change
  if (change.length === 1) delete scope[name]
  else scope[name] = value

  let stored = metadataByScope.get(scope)
  if (metadata) {
    if (!stored) metadataByScope.set(scope, (stored = new Map()))
    stored.set(name, { value, metadata })
  } else stored?.delete(name)
}
