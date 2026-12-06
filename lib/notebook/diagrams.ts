/**
 * Diagrams in a notebook: standard Markdown fences, rendered by Pele.
 *
 *   ```mermaid
 *   pie title Budget
 *     "Rent" : ${rent}
 *     "Food" : ${food}
 *   ```
 *
 * `${expr}` is replaced with the notebook's live value, so dragging a number
 * redraws the diagram. Fenced lines are never evaluated as math.
 */

export interface Fence {
  /** Line index of the opening ``` line. */
  start: number
  /** Line index of the closing ``` line (or the last line, if unclosed). */
  end: number
  closed: boolean
  /** The diagram text between the fences. */
  source: string
}

const OPEN = /^\s*```\s*(mermaid|diagram)\s*$/i
const CLOSE = /^\s*```\s*$/

export function findFences(lines: string[]): Fence[] {
  const fences: Fence[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!OPEN.test(lines[i])) continue
    let j = i + 1
    while (j < lines.length && !CLOSE.test(lines[j])) j++
    const closed = j < lines.length
    const end = closed ? j : lines.length - 1
    fences.push({ start: i, end, closed, source: lines.slice(i + 1, closed ? j : lines.length).join("\n") })
    i = end
  }
  return fences
}

/** Indexes of every line that belongs to a diagram (fences included). */
export function fencedLines(lines: string[]): Set<number> {
  const set = new Set<number>()
  for (const f of findFences(lines)) for (let i = f.start; i <= f.end; i++) set.add(i)
  return set
}

export interface Interpolated {
  source: string
  /** `${…}` that couldn't be computed, with the reason. */
  problems: { expr: string; message: string }[]
}

function plainDecimal(value: number): string {
  const [coefficient, exponent] = String(Number.isInteger(value) ? value : Number(value.toPrecision(12))).split("e")
  if (exponent === undefined) return coefficient

  const sign = coefficient.startsWith("-") ? "-" : ""
  const [whole, fraction = ""] = coefficient.slice(sign.length).split(".")
  const digits = whole + fraction
  const point = whole.length + Number(exponent)
  if (point <= 0) return sign + "0." + "0".repeat(-point) + digits
  if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length)
  return sign + digits.slice(0, point) + "." + digits.slice(point)
}

function labelText(value: string): string {
  // Strip quotes, newlines, Mermaid directive markers (%%), and syntax delimiters
  // so interpolated notebook values cannot inject Mermaid statements or directives.
  return value.replace(/%%/g, " ").replace(/["`\r\n;[\](){}]/g, " ")
}

/**
 * Fill `${expr}` with values. Numbers are written plainly (point decimal, no
 * grouping) because Mermaid needs to parse them, e.g. in pie and xy charts.
 */
export function interpolate(
  source: string,
  evaluate: (expr: string) => { value?: unknown; error?: string },
): Interpolated {
  const problems: Interpolated["problems"] = []
  const out = source.replace(/\$\{([^{}]+)\}/g, (_, raw: string) => {
    const expr = raw.trim()
    const r = evaluate(expr)
    const problem = (message: string) => {
      problems.push({ expr, message })
      return "?"
    }
    if (r.error !== undefined) return problem(r.error)
    const v = r.value
    if (typeof v === "number") {
      return Number.isFinite(v) ? plainDecimal(v) : problem("This expression needs a finite value")
    }
    if (typeof v === "string" || typeof v === "boolean") return labelText(String(v))
    if (v && typeof v === "object" && "__custom_type" in v && v.__custom_type === "quantity") {
      if (
        !("val" in v) ||
        typeof v.val !== "number" ||
        !Number.isFinite(v.val) ||
        !("unit" in v) ||
        typeof v.unit !== "string"
      ) {
        return problem("This quantity needs a finite value and a unit")
      }
      return `${plainDecimal(v.val)} ${labelText(v.unit)}`
    }
    if (v == null) return problem("This expression needs a finite value")
    return problem("Use a number, quantity, text, or boolean in a diagram")
  })
  return { source: out, problems }
}
