import type { ExactIntegers, ExactValue } from "./exact-value"
import type { AstNode } from "./parser"
import type { ExecutionBudget } from "./limits"
/** Startup handshake shared by the notebook and graph worker clients. */
export const WORKER_READY = "mathpad-worker-ready"

export interface Step {
  latex: string
  description: string
}
export interface AlgebraResult {
  result: string
  steps: Step[]
}

export interface EvaluationResult {
  value: unknown
  steps?: Step[]
  stepEquations?: boolean
  notice?: string
  method?: "numerical-search"
  unit?: string
  exactInteger?: string
  exactIntegers?: ExactIntegers
  exact?: ExactValue
  precision?: number
  type:
    | "number"
    | "string"
    | "boolean"
    | "error"
    | "plot"
    | "table"
    | "dataframe"
    | "date"
    | "array"
    | "object"
    | "complex"
    | "quantity"
}

export interface CustomFunctionDefinition {
  name: string
  params: string[]
  body: string
}

export interface Complex {
  re: number
  im: number
  __custom_type: "complex"
}
export interface Quantity {
  val: number
  unit: string
  __custom_type: "quantity"
}

/** Variable scope: own properties only, layered by ./bindings. */
export type Bindings = Record<string, unknown>
/** User-defined functions by lowercase name. */
export type CustomFunctions = Record<string, CustomFunctionDefinition>

export interface ExecutionContext {
  variables: Bindings
  diagnostics?: {
    numericalRoots?: boolean
    rootSearch?: boolean
    cancellation?: boolean
    periodic?: string
    solutionNotice?: string
    steps?: Step[]
    stepEquations?: boolean
  }
  budget?: ExecutionBudget
  customFunctions?: CustomFunctions
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: unknown) => unknown
  opsCount: number
  startTime: number
  depth: number
}
