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

export interface RootIsolation {
  variable: string
  count: number
  exact: boolean[]
  intervals: [number, number][]
}

export interface EvaluationResult {
  equationVariable?: string
  isolation?: RootIsolation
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
  /** A written answer holding rounded numbers, like `x < 1.4142`. */
  approximate?: boolean
  /** Working only the solver knows, such as an antiderivative with its limits put in. */
  work?: { expression: string; note?: string }[]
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
    isolation?: RootIsolation
    numericalRoots?: boolean
    rootSearch?: boolean
    cancellation?: boolean
    periodic?: string
    solutionNotice?: string
    approximate?: boolean
    /** The whole written expression; only its own call may add working. */
    root?: AstNode
    work?: { expression: string; note?: string }[]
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
