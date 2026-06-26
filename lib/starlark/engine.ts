import type { EvaluationResult } from "@/lib/calculator"

export type MathEngineKind = "native" | "starlark"

export interface StarlarkEvalResult {
  ok: boolean
  value: unknown
  globals: Record<string, unknown>
  error?: string
}

type StarlarkModule = {
  default: (input?: RequestInfo | URL | Response | BufferSource | WebAssembly.Module) => Promise<unknown>
  evaluate: (code: string, globalsJson: string) => string
}

let loadPromise: Promise<StarlarkModule> | null = null
let starlarkMod: StarlarkModule | null = null

/** Prefer public URL so Next can serve the wasm asset without bundler wasm plugins. */
const WASM_URL = "/starlark/mathpad_starlark_bg.wasm"

export function isStarlarkReady() {
  return starlarkMod !== null
}

export async function ensureStarlark(): Promise<StarlarkModule> {
  if (starlarkMod) return starlarkMod
  if (!loadPromise) {
    loadPromise = (async () => {
      const mod = (await import("./pkg/mathpad_starlark.js")) as StarlarkModule
      await mod.default(WASM_URL)
      starlarkMod = mod
      return mod
    })().catch((err) => {
      loadPromise = null
      throw err
    })
  }
  return loadPromise
}

export function evaluateStarlarkSync(
  code: string,
  variables: Record<string, unknown> = {},
): StarlarkEvalResult {
  if (!starlarkMod) {
    return {
      ok: false,
      value: null,
      globals: {},
      error: "Starlark WASM not loaded yet",
    }
  }
  const raw = starlarkMod.evaluate(
    code,
    JSON.stringify({ variables: sanitizeGlobals(variables) }),
  )
  try {
    return JSON.parse(raw) as StarlarkEvalResult
  } catch {
    return { ok: false, value: null, globals: {}, error: "Invalid Starlark response" }
  }
}

export async function evaluateStarlark(
  code: string,
  variables: Record<string, unknown> = {},
): Promise<StarlarkEvalResult> {
  await ensureStarlark()
  return evaluateStarlarkSync(code, variables)
}

function sanitizeGlobals(variables: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(variables)) {
    if (v === null || v === undefined) continue
    const t = typeof v
    if (t === "number" || t === "string" || t === "boolean") {
      out[k] = v
      continue
    }
    if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        typeof item === "number" || typeof item === "string" || typeof item === "boolean"
          ? item
          : String(item),
      )
      continue
    }
    // Skip functions / complex native values; Starlark path is expression-oriented.
  }
  return out
}

/** Map Starlark output into the native EvaluationResult shape used by decorations. */
export function starlarkToEvaluationResult(result: StarlarkEvalResult): EvaluationResult {
  if (!result.ok) {
    throw new Error(result.error || "Starlark evaluation failed")
  }
  const value = result.value
  if (typeof value === "number") return { value, type: "number" }
  if (typeof value === "boolean") return { value, type: "boolean" }
  if (typeof value === "string") return { value, type: "string" }
  if (Array.isArray(value)) return { value, type: "string" }
  if (value === null || value === undefined) return { value: null, type: "string" }
  return { value, type: "string" }
}

/**
 * Run one Calca-style line through Starlark.
 * Assignments update `variables` in place; `=>` lines return an EvaluationResult.
 */
export function evaluateLineStarlark(
  text: string,
  variables: Record<string, unknown>,
): { assignment?: { name: string; value: unknown }; result?: EvaluationResult } {
  const arrowIndex = text.indexOf("=>")
  const assignmentPart = arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim()
  const trimmed = assignmentPart.trim()
  if (!trimmed) return {}

  // Function defs are not Starlark-compatible in Calca sugar form — skip.
  if (/^[a-zA-Z_]\w*\s*\([^)]*\)\s*=/.test(trimmed) || /^function\s+/i.test(trimmed)) {
    throw new Error("Custom Calca functions are only supported in the Native engine")
  }

  const assignMatch = trimmed.match(/^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/)
  if (assignMatch) {
    const [, name, op, rhs] = assignMatch
    const evalCode =
      op === "=" || op === ":"
        ? `${name} = (${rhs})`
        : `${name} = ${name} ${op[0]} (${rhs})`
    const out = evaluateStarlarkSync(evalCode, variables)
    if (!out.ok) throw new Error(out.error || "Starlark assignment failed")
    for (const [k, v] of Object.entries(out.globals)) {
      variables[k] = v
    }
    if (out.value !== null && out.value !== undefined && !(name in out.globals)) {
      variables[name] = out.value
    }
    if (arrowIndex === -1) return { assignment: { name, value: variables[name] } }
  } else if (arrowIndex === -1) {
    // Bare statement / expression without => — still run to allow multi-line scripts later
    const out = evaluateStarlarkSync(trimmed, variables)
    if (!out.ok) throw new Error(out.error || "Starlark evaluation failed")
    for (const [k, v] of Object.entries(out.globals)) {
      variables[k] = v
    }
    return {}
  }

  // Explicit evaluation (=>)
  let evalExpr = trimmed
  const nameOnly = trimmed.match(/^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/)
  if (nameOnly) evalExpr = nameOnly[1]

  const out = evaluateStarlarkSync(evalExpr, variables)
  if (!out.ok) throw new Error(out.error || "Starlark evaluation failed")
  for (const [k, v] of Object.entries(out.globals)) {
    variables[k] = v
  }
  return { result: starlarkToEvaluationResult(out) }
}
