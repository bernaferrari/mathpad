type Bindings = Record<string, unknown>

const parents = new WeakMap<Bindings, Bindings>()

/** Layers owned by the evaluator never expose JavaScript's inherited properties. */
export function childBindings(parent: Bindings, names: readonly string[], values: readonly unknown[]): Bindings {
  const local: Bindings = Object.create(null)
  for (let i = 0; i < names.length; i++) local[names[i]] = values[i]
  parents.set(local, parent)
  return local
}

export function readBinding(scope: Bindings | undefined, name: string): unknown {
  for (let layer = scope; layer; layer = parents.get(layer)) {
    if (Object.hasOwn(layer, name)) return layer[name]
  }
}
