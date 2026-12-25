/**
 * Tiny graphs for function definitions: `f(x) = x^2 + 1` gets its shape
 * drawn at the end of the line.
 */
import { ExecutionBudget, ExecutionLimitError } from "../math/limits"
import { makeJumpCheck } from "./graph-features"
import { sampleGraphGrid } from "./graph-samples"
import { captureDependencies } from "../math/dependencies"
import { assertFiniteValue } from "../math/values"
import { graphFunctionSampler, type CustomFunctionDefinition } from "@/lib/calculator"

import { SPARK_W as _W, SPARK_H as _H, type Sparkline as _Sparkline } from "./sparkline-types"

export const SPARK_W = _W
export const SPARK_H = _H
export type { Sparkline } from "./sparkline-types"
// Keep the worker bounded while allowing a coarse preview on slower devices.
export function sparklineBudget() {
  return new ExecutionBudget(100_000, 1000)
}

const SAMPLES = 48
const X_MIN = -5
const X_MAX = 5

type Sparkline = _Sparkline

/**
 * What a function's graph depends on: the values and functions its body
 * uses (following calls into other notebook functions).
 */
export function dependencyKey(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
): string {
  const stamp = captureDependencies(`${name}(0)`, variables, functions)
  if (!stamp) throw new ExecutionLimitError("Graph dependencies cannot be cached")
  for (const [, value] of stamp.variables) {
    if (value !== undefined) assertFiniteValue(value, true)
  }
  const key = JSON.stringify([
    stamp.functions,
    stamp.variables.map(([name, value, fraction]) => [name, typeof value, value, fraction]),
  ])
  if (key.length > 100_000) throw new ExecutionLimitError("Graph dependencies are too large")
  return key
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
  budget = sparklineBudget(),
): Sparkline | null {
  let key: string
  try {
    key = dependencyKey(name, variables, functions)
  } catch {
    return sparkline(name, variables, functions, budget)
  }
  if (cache.has(key)) return cache.get(key)!
  const spark = sparkline(name, variables, functions, budget)
  if (budget.expired) return spark
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  cache.set(key, spark)
  return spark
}

/** Sample a one-input notebook function; null when it isn't graphable. */
export function sparkline(
  name: string,
  variables: Record<string, unknown>,
  functions: Record<string, CustomFunctionDefinition>,
  budget = sparklineBudget(),
): Sparkline | null {
  const sample = graphFunctionSampler(name, variables, functions, budget)
  const ys = sampleGraphGrid(X_MIN, X_MAX, SAMPLES, sample, budget)
  const finite = ys.filter((y): y is number => y !== null)
  if (!finite.length || finite.length < (ys.length - 1) / 2) return null
  // Work in normalized coordinates so finite extremes never overflow the span,
  // and padding a large constant does not round back to that same constant.
  const scale = Math.max(...finite.map(Math.abs)) || 1
  let lo = Math.min(...finite.map((y) => y / scale))
  let hi = Math.max(...finite.map((y) => y / scale))
  if (hi === lo) {
    lo -= 1
    hi += 1
  }
  const pad = 2
  const sx = (i: number) => (i / (ys.length - 1)) * SPARK_W
  const sy = (y: number) => pad + (1 - (y / scale - lo) / (hi - lo)) * (SPARK_H - pad * 2)
  const isJump = makeJumpCheck(ys)
  let path = ""
  let pen = false
  ys.forEach((y, i) => {
    if (y === null) {
      pen = false
      return
    }
    if (pen && isJump(i - 1)) pen = false
    path += `${pen ? "L" : "M"}${sx(i).toFixed(1)},${sy(y).toFixed(1)}`
    pen = true
  })
  return { path, axisY: lo <= 0 && hi >= 0 ? sy(0) : null }
}
