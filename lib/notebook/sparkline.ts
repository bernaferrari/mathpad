/**
 * Tiny graphs for function definitions: `f(x) = x^2 + 1` gets its shape
 * drawn at the end of the line.
 */
import { ExecutionBudget, ExecutionLimitError } from "../math/limits"
import { codeMask } from "../math/source"
import { assertFiniteValue } from "../math/values"
import { evaluateExpression, type CustomFunctionDefinition } from "@/lib/calculator"

export const SPARK_W = 64
export const SPARK_H = 20
const SAMPLES = 48
const X_MIN = -5
const X_MAX = 5

export interface Sparkline {
  /** SVG path in a SPARK_W × SPARK_H box. */
  path: string
  /** y of the x-axis, when y = 0 is in view. */
  axisY: number | null
}

/**
 * What a function's graph depends on: the values and functions its body
 * uses (following calls into other notebook functions).
 */
export function dependencyKey(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): string {
  const seen = new Set<string>()
  const seenVariables = new Set<string>()
  const parts: string[] = []
  let characters = 0
  const append = (part: string) => {
    characters += part.length
    if (characters > 100_000) throw new ExecutionLimitError("Graph dependencies are too large")
    parts.push(part)
  }
  const visit = (fnName: string) => {
    const key = Object.hasOwn(functions, fnName.toLowerCase()) ? fnName.toLowerCase() : fnName
    const fn = Object.hasOwn(functions, key) ? functions[key] : undefined
    if (!fn || seen.has(fn.name)) return
    seen.add(fn.name)
    append(`${fn.name}(${fn.params.join(",")})=${fn.body}`)
    for (const [word] of codeMask(fn.body).matchAll(/\b[a-zA-Z_]\w*\b/g)) {
      if (fn.params.includes(word)) continue
      if (Object.hasOwn(variables, word)) {
        if (seenVariables.has(word)) continue
        seenVariables.add(word)
        const value = variables[word]
        assertFiniteValue(value, true)
        append(`${word}=${JSON.stringify(value)}`)
        if (value && typeof value === "object" && "__customFn" in value && typeof value.__customFn === "string") visit(value.__customFn)
      }
      else visit(word)
    }
  }
  visit(name)
  return parts.join(";")
}

const cache = new Map<string, Sparkline | null>()
const CACHE_LIMIT = 300

/**
 * Cached by what the graph depends on, so a keystroke only redraws graphs
 * whose inputs changed.
 */
export function cachedSparkline(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget = new ExecutionBudget(100_000, 200),
): Sparkline | null {
  let key: string
  try { key = dependencyKey(name, variables, functions) }
  catch { return null } // Optional previews must never prevent notebook evaluation.
  if (cache.has(key)) return cache.get(key)!
  const spark = sparkline(name, variables, functions, budget)
  if (budget.operations > budget.maxOperations || Date.now() - budget.started > budget.maxTimeMs) return null
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, spark)
  return spark
}

/** Sample a one-input notebook function; null when it isn't graphable. */
export function sparkline(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget = new ExecutionBudget(100_000, 200),
): Sparkline | null {
  const ys: (number | null)[] = []
  for (let i = 0; i <= SAMPLES; i++) {
    const x = X_MIN + ((X_MAX - X_MIN) * i) / SAMPLES
    const r = evaluateExpression(`${name}(${x})`, variables as any, false, functions, budget)
    if (budget.operations > budget.maxOperations || Date.now() - budget.started > budget.maxTimeMs) return null
    ys.push(typeof r.value === "number" && Number.isFinite(r.value) ? r.value : null)
  }
  const finite = ys.filter((y): y is number => y !== null)
  if (finite.length < SAMPLES / 2) return null
  // Work in normalized coordinates so finite extremes never overflow the span,
  // and padding a large constant does not round back to that same constant.
  const scale = Math.max(...finite.map(Math.abs)) || 1
  let lo = Math.min(...finite.map(y => y / scale))
  let hi = Math.max(...finite.map(y => y / scale))
  if (hi === lo) {
    lo -= 1
    hi += 1
  }
  const pad = 2
  const sx = (i: number) => (i / SAMPLES) * SPARK_W
  const sy = (y: number) => pad + (1 - (y / scale - lo) / (hi - lo)) * (SPARK_H - pad * 2)
  let path = ""
  let pen = false
  ys.forEach((y, i) => {
    if (y === null) {
      pen = false
      return
    }
    path += `${pen ? "L" : "M"}${sx(i).toFixed(1)},${sy(y).toFixed(1)}`
    pen = true
  })
  return { path, axisY: lo <= 0 && hi >= 0 ? sy(0) : null }
}
