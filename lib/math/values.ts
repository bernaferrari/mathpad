export const MAX_VALUE_ENTRIES = 100_000
export const MAX_VALUE_CHARACTERS = 1_000_000

/** Validate both actual storage and expanded work, including repeated references in array trees. */
export function assertFiniteValue(value: unknown, allowInfinity = false): void {
  const sizes = new WeakMap<object, { entries: number; characters: number }>()
  const active = new WeakSet<object>()
  const visit = (v: unknown, depth: number): { entries: number; characters: number } => {
    if (depth > 100) throw new Error("The result is too deeply nested")
    if (typeof v === "number") {
      if (Number.isNaN(v)) throw new Error("The result is undefined (not a real number)")
      if (!Number.isFinite(v) && !allowInfinity) throw new Error("The result is too large to represent (overflow)")
    } else if (v === undefined) throw new Error("This expression doesn't produce a value")
    else if (v instanceof Date && Number.isNaN(v.getTime())) throw new Error("Invalid date")
    if (v !== null && typeof v === "object") {
      const cached = sizes.get(v)
      if (cached) return cached
      if (active.has(v)) throw new Error("Cyclic values aren't supported")
      active.add(v)
      const tagged = v as Record<string, unknown>
      if (tagged.__custom_type === "quantity" && (typeof tagged.val !== "number" || typeof tagged.unit !== "string"))
        throw new Error("A quantity needs a numeric value and a unit")
      if (tagged.__custom_type === "complex" && (typeof tagged.re !== "number" || typeof tagged.im !== "number"))
        throw new Error("A complex number needs numeric real and imaginary parts")
      const total = { entries: 1, characters: 0 }
      if (!Array.isArray(v) && !(v instanceof Map)) {
        for (const key of Object.keys(v)) {
          total.characters += key.length
          if (total.characters > MAX_VALUE_CHARACTERS) throw new Error("The result text is too large")
        }
      }
      // Grouped dataframes keep their rows in Maps; Object.values(Map) is empty.
      const children = v instanceof Map ? mapChildren(v) : Object.values(v)
      for (const child of children) {
        const size = visit(child, depth + 1)
        total.entries += size.entries
        total.characters += size.characters
        if (total.entries > MAX_VALUE_ENTRIES || total.characters > MAX_VALUE_CHARACTERS)
          throw new Error("The result is too large — use a smaller list or shorter text")
      }
      active.delete(v)
      sizes.set(v, total)
      return total
    }
    const characters = typeof v === "string" ? v.length : 0
    if (characters > MAX_VALUE_CHARACTERS) throw new Error("The result text is too large")
    return { entries: 1, characters }
  }
  visit(value, 0)
}

/** Bounded traversal prevents native flat(Infinity) from allocating exponential output. */
export function flattenValues(values: unknown[]): unknown[] {
  assertFiniteValue(values)
  const result: unknown[] = []
  const stack = [...values].reverse()
  while (stack.length) {
    const next = stack.pop()
    if (Array.isArray(next)) for (let i = next.length - 1; i >= 0; i--) stack.push(next[i])
    else result.push(next)
    if (stack.length + result.length > MAX_VALUE_ENTRIES) throw new Error("The flattened list is too large")
  }
  return result
}

/** List equality is structural; ordering lists must be explicit rather than truthy-array coercion. */
export function compareValues(
  operator: string,
  left: unknown,
  right: unknown,
  scalar: (op: string, a: unknown, b: unknown) => unknown,
): boolean {
  if (Array.isArray(left)) assertFiniteValue(left)
  if (Array.isArray(right)) assertFiniteValue(right)
  return compare(operator, left, right)

  function compare(operator: string, left: unknown, right: unknown): boolean {
    if (Array.isArray(left) || Array.isArray(right)) {
      if (operator !== "==" && operator !== "!=")
        throw new Error("Compare individual list entries with map(list, expression); lists have no single ordering")
      const equal =
        Array.isArray(left) &&
        Array.isArray(right) &&
        left.length === right.length &&
        left.every((value, index) => compare("==", value, right[index]))
      return operator === "==" ? equal : !equal
    }
    const result = scalar(operator, left, right)
    if (typeof result !== "number" && typeof result !== "boolean")
      throw new Error("This comparison needs individual values")
    return Boolean(result)
  }
}

function* mapChildren(value: Map<unknown, unknown>) {
  for (const [key, item] of value) {
    yield key
    yield item
  }
}
