import { readBinding, type Bindings } from "../math/bindings"
import { exactEntryAt } from "../math/exact-collections"
import type { AstNodeOf } from "../math/parse"
import { builtinCallName, indexedSeriesVariable } from "../math/parser"
import {
  addRational,
  divideRational,
  fromLiteral,
  integer,
  multiplyRational,
  rationalBinary,
  type Rational,
} from "../math/rational"
import { listSeparator } from "./locale"
import { atom, decimal, grouped, type Row } from "./work-values"

const expandedCount = 8
const maxSummaryCount = 512

// For a large named column keep the derivation symbolic. Statistics flatten
// nested lists, so the outer length is only the population for flat inputs.
function columnSummary(name: string, column: string, list: unknown[]): Row[] {
  if (!list.every((entry) => typeof entry === "number")) return []
  const n = list.length
  const half = Math.floor(n / 2)
  const sep = listSeparator()
  switch (name) {
    case "mean":
    case "avg":
      return [{ expression: `sum(${column}) / ${n}`, note: "Divide the sum by the count" }]
    case "sum":
      return [
        {
          expression: `sum(take(${column}${sep}${half})) + sum(slice(${column}${sep}${half}))`,
          note: `Add the first ${half} values to the remaining ${n - half}`,
        },
      ]
    case "median":
      return [
        {
          expression: `median(sort(${column}))`,
          note: n % 2 ? `Take position ${half + 1}` : `Average positions ${half} and ${half + 1}`,
        },
      ]
    case "min":
    case "max": {
      const end = name === "min" ? "first" : "last"
      return [{ expression: `${end}(sort(${column}))`, note: `Sort and take the ${end} value` }]
    }
    case "variance":
      return [{ expression: `variance(${column})`, note: `Add the squared distances from the mean and divide by ${n}` }]
    default:
      return [{ expression: `sqrt(variance(${column}))`, note: "Take the square root of the population variance" }]
  }
}

// Exact array metadata lives in a WeakMap in the worker. A cloned list
// retains only the numbers, so use their full decimal spellings or skip.
function listValue(list: unknown[], i: number): Rational | undefined {
  const saved = exactEntryAt(list, i)
  if (saved) return saved
  const raw = list[i]
  if (typeof raw !== "number" || !Number.isFinite(raw) || String(raw).length > 14) return
  const value = fromLiteral(String(Math.abs(raw)))
  return value && raw < 0 ? { ...value, numerator: -value.numerator } : value
}

function fraction(value: Rational): string | undefined {
  const short = decimal(value)
  if (short) return short
  const ratio = `${value.numerator} / ${value.denominator}`
  return ratio.length <= 24 ? ratio : undefined
}

function spread(values: Rational[], root: boolean): Row[] {
  const count = integer(BigInt(values.length))
  const mean = divideRational(values.reduce(addRational), count)
  const center = fraction(mean)
  if (!center) return []
  const wrap = (s: string) => (root ? `sqrt(${s})` : s)
  const squared = values.map((value) => {
    const difference = rationalBinary("-", value, mean)!
    return multiplyRational(difference, difference)
  })
  const rows: Row[] = []
  if (values.length <= expandedCount) {
    const terms = values.map((value) => `(${decimal(value)} - ${grouped(center)})^2`).join(" + ")
    if (terms.length <= 140)
      rows.push({
        expression: wrap(`(${terms}) / ${values.length}`),
        note: `Square each distance from the mean of ${center}`,
      })
  }
  const sum = squared.reduce(addRational)
  const total = fraction(sum)
  if (total)
    rows.push({
      expression: wrap(`${total.includes("/") ? `(${total})` : total} / ${values.length}`),
      note: rows.length
        ? "Divide the sum of squares by the population size"
        : `Sum the squared distances from ${center} and divide by ${values.length}`,
    })
  const variance = fraction(divideRational(sum, count))
  if (root && variance)
    rows.push({ expression: wrap(variance), note: "Take the square root of the population variance" })
  return rows
}

function ordered(values: Rational[], name: string): Row[] {
  values.sort((a, b) => Number(a.numerator * b.denominator - b.numerator * a.denominator))
  const n = values.length
  const middle = Math.floor(n / 2)
  const isMedian = name === "median"
  const rows: Row[] = []
  if (n <= expandedCount) {
    rows.push({
      expression: `${name}([${values.map(decimal).join(listSeparator())}])`,
      note: isMedian ? "Sort and find the middle" : `Sort and take the ${name === "min" ? "first" : "last"} value`,
    })
  }
  if (isMedian && n % 2 === 0) {
    rows.push({
      expression: `(${decimal(values[middle - 1])} + ${grouped(decimal(values[middle])!)}) / 2`,
      note: `Average the two middle values at positions ${middle} and ${middle + 1}`,
    })
  } else if (!rows.length) {
    const index = isMedian ? middle : name === "min" ? 0 : n - 1
    rows.push({ expression: decimal(values[index])!, note: `Sort the ${n} values and take position ${index + 1}` })
  }
  return rows
}

function totals(values: Rational[], mean: boolean): Row[] {
  const n = values.length
  // For a long series show at most four consecutive subtotals.
  const size = n <= expandedCount ? 1 : Math.ceil(n / 4)
  const terms: string[] = []
  for (let i = 0; i < n; i += size) {
    const text = decimal(values.slice(i, i + size).reduce(addRational))
    if (!text) return []
    terms.push(grouped(text))
  }
  const sum = terms.join(" + ")
  const rows: Row[] = [
    {
      expression: mean ? `(${sum}) / ${n}` : sum,
      note:
        size > 1
          ? `Add ${n} values in groups of up to ${size}`
          : mean
            ? "Divide the sum by the count"
            : "Add the values",
    },
  ]
  const total = decimal(values.reduce(addRational))
  if (mean && total) rows.push({ expression: `${total} / ${n}`, note: "Add the values" })
  return rows
}

export function statistics(node: AstNodeOf<"call">, scope: Bindings): Row[] {
  const name = builtinCallName(node.name)
  const root = ["stdev", "stddev", "std"].includes(name)
  if (!root && !["sum", "mean", "avg", "median", "variance", "min", "max"].includes(name)) return []
  if (indexedSeriesVariable(name, node.args, (variable) => Object.hasOwn(scope, variable))) return []
  const arg = node.args[0]
  const list = node.args.length === 1 && arg?.type === "identifier" && readBinding(scope, arg.name)
  const items = node.args.length === 1 && arg?.type === "array" ? arg.elements : node.args
  const count = Array.isArray(list) ? list.length : items.length
  if (count < 2) return []
  const summary = () => (Array.isArray(list) && arg.type === "identifier" ? columnSummary(name, arg.name, list) : [])
  // Inline lists already have the parser's token bound. Imported columns
  // can be far larger, so avoid allocating and sorting a copy of those.
  if (Array.isArray(list) && count > maxSummaryCount) return summary()
  const values: Rational[] = []
  for (let i = 0; i < count; i++) {
    const value = Array.isArray(list) ? listValue(list, i) : atom(items[i], scope)
    if (!value || !decimal(value)) return summary()
    values.push(value)
  }
  if (root || name === "variance") return spread(values, root)
  if (["min", "max", "median"].includes(name)) return ordered(values, name)
  return totals(values, name !== "sum")
}
