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

/**
 * Fill `${expr}` with values. Numbers are written plainly (point decimal, no
 * grouping) because Mermaid needs to parse them, e.g. in pie and xy charts.
 */
export function interpolate(source: string, evaluate: (expr: string) => { value?: unknown; error?: string }): Interpolated {
  const problems: Interpolated["problems"] = []
  const out = source.replace(/\$\{([^{}]+)\}/g, (_, raw: string) => {
    const expr = raw.trim()
    const r = evaluate(expr)
    if (r.error !== undefined) {
      problems.push({ expr, message: r.error })
      return "?"
    }
    const v = r.value
    if (v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))) {
      problems.push({ expr, message: "This expression needs a finite value" })
      return "?"
    }
    if (typeof v === "number") return String(Number(v.toPrecision(12)))
    if (v && typeof v === "object" && (v as any).__custom_type === "quantity") {
      const q = v as { val: unknown; unit: unknown }
      if (typeof q.val !== "number" || !Number.isFinite(q.val) || typeof q.unit !== "string") {
        problems.push({ expr, message: "This quantity needs a finite value and a unit" })
        return "?"
      }
      return `${Number(q.val.toPrecision(12))} ${q.unit.replace(/["`\r\n]/g, " ")}`
    }
    // Text goes into labels: keep it on one line and free of quotes/fences.
    return String(v).replace(/["`\r\n]/g, " ")
  })
  return { source: out, problems }
}
