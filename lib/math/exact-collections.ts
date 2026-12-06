import type { ExactIntegers } from "./exact-value"
import type { ExecutionBudget } from "./limits"
import type { Scalar } from "./symbolic-scalar"
import {
  addRational,
  divideRational,
  integer,
  multiplyRational,
  projectRational,
  rationalBinary,
  type Rational,
} from "./rational"

export type ExactEntry = Rational | ExactList | undefined
export type ExactList = readonly ExactEntry[]

export function isExactList(value: ExactEntry | Scalar): value is ExactList {
  return Array.isArray(value)
}

const MAX_EXACT_DETERMINANT_ORDER = 12
const MAX_EXACT_MATRIX_TERMS = 4096

// The public values stay ordinary arrays. The worker's scope history and aliases
// retain the original references, so they share the same exact entries.
const entriesByList = new WeakMap<readonly unknown[], ReadonlyMap<number, { value: unknown; exact: Rational }>>()

export function rememberEntries(list: readonly unknown[], entries: ExactList) {
  let known: Map<number, { value: unknown; exact: Rational }> | undefined
  entries.forEach((exact, index) => {
    if (exact && !isExactList(exact)) (known ??= new Map()).set(index, { value: list[index], exact })
  })
  if (known) entriesByList.set(list, known)
}

export function exactEntryAt(list: readonly unknown[], index: number): Rational | undefined {
  const saved = entriesByList.get(list)?.get(index)
  if (saved && Object.is(saved.value, list[index])) return saved.exact
}

export function readExactList(list: readonly unknown[], budget: ExecutionBudget, depth = 0): ExactList | undefined {
  if (depth > 100) return
  budget.check(list.length)
  return list.map((value, index) =>
    Array.isArray(value) ? readExactList(value, budget, depth + 1) : exactEntryAt(list, index),
  )
}

export function isCompleteExactList(list: ExactList, budget: ExecutionBudget): boolean {
  budget.check(list.length)
  return list.every((entry) => entry !== undefined && (!isExactList(entry) || isCompleteExactList(entry, budget)))
}

export function projectExactList(list: ExactList, budget: ExecutionBudget): unknown[] {
  budget.check(list.length)
  const values = list.map((entry) => {
    if (isExactList(entry)) return projectExactList(entry, budget)
    return entry && projectRational(entry).value
  })
  rememberEntries(values, list)
  return values
}

/** Only wide integer digits need to cross the worker boundary for array display. */
export function exactIntegersIn(list: readonly unknown[], budget: ExecutionBudget): ExactIntegers | undefined {
  budget.check(list.length)
  let result: ExactIntegers | undefined
  list.forEach((value, index) => {
    const entry = typeof value === "number" && !Number.isSafeInteger(value) ? exactEntryAt(list, index) : undefined
    const digits = entry?.denominator === 1n ? String(entry.numerator) : undefined
    const child = Array.isArray(value) ? exactIntegersIn(value, budget) : digits
    if (child !== undefined) (result ??= {})[index] = child
  })
  return result
}

function isRationalEntry(entry: ExactEntry): entry is Rational {
  return entry !== undefined && !isExactList(entry)
}

function rationalMatrix(list: ExactList): Rational[][] | undefined {
  const width = isExactList(list[0]) ? list[0].length : 0
  if (!width) return
  const rows: Rational[][] = []
  for (const row of list) {
    if (!isExactList(row) || row.length !== width || !row.every(isRationalEntry)) return
    rows.push([...row])
  }
  return rows
}

function dot(left: readonly Rational[], right: readonly Rational[], budget: ExecutionBudget): Rational | undefined {
  if (left.length !== right.length) return
  let total = integer(0n)
  for (let i = 0; i < left.length; i++) {
    budget.check()
    total = addRational(total, multiplyRational(left[i], right[i]))
  }
  return total
}

function sum(entries: ExactList, budget: ExecutionBudget): Rational | undefined {
  let total = integer(0n)
  for (const entry of entries) {
    budget.check()
    const value = isExactList(entry) ? sum(entry, budget) : entry
    if (!value) return
    total = addRational(total, value)
  }
  return total
}

function determinant(matrix: Rational[][], budget: ExecutionBudget): Rational {
  let result = integer(1n)
  for (let col = 0; col < matrix.length; col++) {
    const pivot = matrix.findIndex((row, index) => index >= col && row[col].numerator !== 0n)
    if (pivot === -1) return integer(0n)
    if (pivot !== col) {
      const first = matrix[col]
      matrix[col] = matrix[pivot]
      matrix[pivot] = first
      result = { ...result, numerator: -result.numerator }
    }
    const diagonal = matrix[col][col]
    result = multiplyRational(result, diagonal)
    for (let row = col + 1; row < matrix.length; row++) {
      const entry = matrix[row][col]
      if (entry.numerator === 0n) continue
      const factor = divideRational({ ...entry, numerator: -entry.numerator }, diagonal)
      for (let j = col + 1; j < matrix.length; j++) {
        budget.check()
        matrix[row][j] = addRational(matrix[row][j], multiplyRational(factor, matrix[col][j]))
      }
    }
  }
  return result
}

export const EXACT_COLLECTION_FUNCTIONS = new Set([
  "sum",
  "dot",
  "det",
  "transpose",
  "matmul",
  "first",
  "last",
  "take",
  "slice",
])

export function exactCollectionCall(name: string, args: ExactList, budget: ExecutionBudget): ExactEntry {
  if (name === "sum") return sum(args, budget)
  const [left, right, end] = args
  if (isExactList(left)) {
    if (name === "first" && args.length === 1) return left[0]
    if (name === "last" && args.length === 1) return left.at(-1)
    if ((name === "take" || name === "slice") && isRationalEntry(right)) {
      const index = Number(right.numerator / right.denominator)
      if (args.length === 2) return name === "take" ? left.slice(0, index) : left.slice(index)
      if (name === "slice" && args.length === 3 && isRationalEntry(end))
        return left.slice(index, Number(end.numerator / end.denominator))
    }
  }
  if (
    name === "dot" &&
    args.length === 2 &&
    isExactList(left) &&
    isExactList(right) &&
    left.every(isRationalEntry) &&
    right.every(isRationalEntry)
  )
    return dot(left, right, budget)
  if (name === "det" && args.length === 1 && isExactList(left) && left.length <= MAX_EXACT_DETERMINANT_ORDER) {
    const matrix = rationalMatrix(left)
    if (matrix && matrix[0].length === matrix.length) return determinant(matrix, budget)
  }
  if (name === "transpose" && args.length === 1 && isExactList(left)) {
    const matrix = rationalMatrix(left)
    if (matrix) return matrix[0].map((_, col) => matrix.map((row) => row[col]))
    if (!isExactList(left[0])) return left
  }
  if (name === "matmul" && args.length === 2 && isExactList(left) && isExactList(right)) {
    const a = rationalMatrix(left),
      b = rationalMatrix(right)
    if (a && b) return multiply(a, b, budget)
  }
}

function multiply(a: Rational[][], b: Rational[][], budget: ExecutionBudget): ExactList | undefined {
  if (a[0].length !== b.length || a.length * b.length * b[0].length > MAX_EXACT_MATRIX_TERMS) return
  const columns = b[0].map((_, col) => b.map((row) => row[col]))
  return a.map((row) => columns.map((col) => dot(row, col, budget)))
}

export function exactCollectionBinary(
  op: string,
  left: ExactEntry,
  right: ExactEntry,
  budget: ExecutionBudget,
): ExactEntry {
  budget.check()
  if (!left || !right) return
  if (op === "*" && isExactList(left) && isExactList(right) && isExactList(left[0])) {
    const a = rationalMatrix(left)
    if (!a) return
    if (right.every(isRationalEntry)) {
      if (a[0].length !== right.length || a.length * right.length > MAX_EXACT_MATRIX_TERMS) return
      return a.map((row) => dot(row, right, budget))
    }
    const b = rationalMatrix(right)
    return b && multiply(a, b, budget)
  }
  if (!["+", "-", "*", "/"].includes(op)) return
  if (isExactList(left) || isExactList(right)) {
    if (isExactList(left) && isExactList(right) && left.length !== right.length) return
    const count = isExactList(left) ? left.length : isExactList(right) ? right.length : 0
    const entries: ExactEntry[] = []
    for (let i = 0; i < count; i++) {
      const value = exactCollectionBinary(
        op,
        isExactList(left) ? left[i] : left,
        isExactList(right) ? right[i] : right,
        budget,
      )
      if (value === undefined) return
      entries.push(value)
    }
    return entries
  }
  return rationalBinary(op, left, right)
}
