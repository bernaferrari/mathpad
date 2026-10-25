/** Validate complete results, including matrices, objects and dataframe rows. */
export function assertFiniteValue(value: unknown, allowInfinity = false): void {
  const seen = new WeakSet<object>()
  let count = 0
  const visit = (v: unknown, depth: number) => {
    if (++count > 100_000 || depth > 100) throw new Error("The result is too large to inspect")
    if (typeof v === "number") {
      if (Number.isNaN(v)) throw new Error("The result is undefined (not a real number)")
      if (!Number.isFinite(v) && !allowInfinity) throw new Error("The result is too large to represent (overflow)")
    } else if (v === undefined) throw new Error("This expression doesn't produce a value")
    else if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) throw new Error("Invalid date")
    } else if (v !== null && typeof v === "object" && !seen.has(v)) {
      seen.add(v)
      const tagged = v as Record<string, unknown>
      if (tagged.__custom_type === "quantity" && (typeof tagged.val !== "number" || typeof tagged.unit !== "string"))
        throw new Error("A quantity needs a numeric value and a unit")
      if (tagged.__custom_type === "complex" && (typeof tagged.re !== "number" || typeof tagged.im !== "number"))
        throw new Error("A complex number needs numeric real and imaginary parts")
      for (const child of Object.values(v)) visit(child, depth + 1)
    }
  }
  visit(value, 0)
}
