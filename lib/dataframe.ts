import { compensatedSum, mean, median, standardDeviation } from "./math/statistics"

/** Missing cells must not become numeric zero through Number(null) or Number(""). */
function numericValues(values: unknown[]): number[] {
  return values
    .filter((v) => typeof v === "number" || (typeof v === "string" && v.trim() !== ""))
    .map(Number)
    .filter(Number.isFinite)
}

/** One row of named cells. Rows own their keys; nothing is inherited. */
export type Row = Record<string, unknown>

function validateCount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Row count must be a nonnegative whole number")
}

export class DataFrame {
  data: Row[]
  columns: string[]

  constructor(data: unknown[], columns?: string[]) {
    if (!Array.isArray(data) || !data.every((row) => row !== null && typeof row === "object" && !Array.isArray(row)))
      throw new Error("dataframe needs rows of named values")
    this.data = data as Row[]
    this.columns = columns ?? [...new Set(this.data.flatMap((row) => Object.keys(row)))]
  }

  get length() {
    return this.data.length
  }

  head(n: number = 5): DataFrame {
    validateCount(n)
    return new DataFrame(this.data.slice(0, n), this.columns)
  }

  tail(n: number = 5): DataFrame {
    validateCount(n)
    return new DataFrame(n === 0 ? [] : this.data.slice(-n), this.columns)
  }

  private requireColumn(col: string) {
    if (typeof col !== "string" || !this.columns.includes(col)) throw new Error(`Unknown column: ${String(col)}`)
  }

  select(cols: string[]): DataFrame {
    if (!Array.isArray(cols)) throw new Error("select needs a list of column names")
    cols.forEach((col) => this.requireColumn(col))
    return new DataFrame(
      this.data.map((row) => {
        const newRow: Row = Object.create(null)
        cols.forEach((c) => (newRow[c] = Object.hasOwn(row, c) ? (row[c] ?? null) : null))
        return newRow
      }),
      cols,
    )
  }

  filter(predicate: (row: Row) => boolean): DataFrame {
    return new DataFrame(this.data.filter(predicate), this.columns)
  }

  sort(col: string, asc: boolean = true): DataFrame {
    this.requireColumn(col)
    const missing = (v: unknown) => v === null || v === undefined || (typeof v === "number" && Number.isNaN(v))
    const read = (row: Row, col: string) => (Object.hasOwn(row, col) ? row[col] : undefined)
    const sorted = [...this.data].sort((a, b) => {
      const va = read(a, col),
        vb = read(b, col)
      const am = missing(va),
        bm = missing(vb)
      // missing values always sort to the end, regardless of direction
      if (am && bm) return 0
      if (am) return 1
      if (bm) return -1
      // Cells are text, numbers or booleans; JavaScript's ordering compares like with like.
      const x = va as string | number,
        y = vb as string | number
      if (x < y) return asc ? -1 : 1
      if (x > y) return asc ? 1 : -1
      return 0
    })
    return new DataFrame(sorted, this.columns)
  }

  groupBy(col: string): GroupedDataFrame {
    this.requireColumn(col)
    const groups = new Map<unknown, Row[]>()
    this.data.forEach((row) => {
      const key = Object.hasOwn(row, col) ? (row[col] ?? null) : null
      if (key !== null && !["string", "number", "boolean"].includes(typeof key))
        throw new Error("Group keys must be text, numbers, booleans or null")
      const rows = groups.get(key) ?? []
      rows.push(row)
      groups.set(key, rows)
    })
    return new GroupedDataFrame(groups, this.columns)
  }

  // Statistical helpers
  col(name: string): number[] {
    this.requireColumn(name)
    return numericValues(this.data.map((r) => (Object.hasOwn(r, name) ? r[name] : undefined)))
  }

  describe(): Record<string, Record<string, number>> {
    const numericCols = this.columns.filter((c) => this.col(c).length > 0)
    const stats: Record<string, Record<string, number>> = Object.create(null)
    for (const c of numericCols) {
      const vals = this.col(c)
      if (vals.length === 0) continue
      stats[c] = {
        mean: mean(vals),
        median: median(vals),
        min: vals.reduce((a, b) => Math.min(a, b)),
        max: vals.reduce((a, b) => Math.max(a, b)),
        std: standardDeviation(vals),
      }
    }
    return stats
  }

  toString(): string {
    return `DataFrame(${this.length} rows)`
  }
}

export class GroupedDataFrame {
  groups: Map<unknown, Row[]>

  constructor(
    groups: Map<unknown, Row[]>,
    private columns: string[],
  ) {
    this.groups = groups
  }

  agg(aggregations: Record<string, string>): DataFrame {
    if (!aggregations || typeof aggregations !== "object" || Array.isArray(aggregations))
      throw new Error("agg needs column names mapped to aggregation operations")
    for (const col of Object.keys(aggregations)) {
      if (!this.columns.includes(col)) throw new Error(`Unknown column: ${col}`)
    }
    for (const op of Object.values(aggregations)) {
      if (!["sum", "mean", "count", "min", "max"].includes(op)) throw new Error(`Unknown aggregation: ${op}`)
    }
    const results: Row[] = []
    for (const [groupKey, rows] of this.groups) {
      const res: Row = { group: groupKey } // 'group' column hardcoded for now
      for (const [col, op] of Object.entries(aggregations)) {
        const vals = numericValues(rows.map((r) => r[col]))
        if (op === "sum") res[`${col}_sum`] = compensatedSum(vals)
        else if (op === "mean") res[`${col}_mean`] = vals.length ? mean(vals) : null
        else if (op === "count") res[`${col}_count`] = rows.length
        else if (op === "min") res[`${col}_min`] = vals.length ? vals.reduce((a, b) => Math.min(a, b)) : null
        else if (op === "max") res[`${col}_max`] = vals.length ? vals.reduce((a, b) => Math.max(a, b)) : null
      }
      results.push(res)
    }
    return new DataFrame(results, ["group", ...Object.entries(aggregations).map(([column, op]) => `${column}_${op}`)])
  }
}
