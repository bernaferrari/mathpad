/** One budget is shared by the entire notebook, including calls, calculus and solvers. */
export class ExecutionLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ExecutionLimitError"
  }
}

export class ExecutionBudget {
  operations = 0
  /** Resource failures may be returned as display errors, but cannot become cached answers. */
  exhausted = false
  readonly started = Date.now()
  constructor(
    readonly maxOperations = 250_000,
    readonly maxTimeMs = 1000,
  ) {}
  get expired(): boolean {
    return this.exhausted || this.operations > this.maxOperations || Date.now() - this.started > this.maxTimeMs
  }
  check(cost = 1) {
    this.operations += cost
    if (this.operations > this.maxOperations)
      throw new ExecutionLimitError(
        "Operation limit exceeded — simplify this notebook or split it into smaller notebooks",
      )
    if (Date.now() - this.started > this.maxTimeMs)
      throw new ExecutionLimitError("Time limit exceeded — simplify this notebook or split it into smaller notebooks")
  }
}

export const MAX_MATRIX_CELLS = 40_000
export function matrixDimensions(rows: number, cols: number) {
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) || rows < 1 || cols < 1)
    throw new Error("Matrix dimensions must be positive whole numbers")
  if (rows * cols > MAX_MATRIX_CELLS) throw new ExecutionLimitError(`Matrix too large (max ${MAX_MATRIX_CELLS} cells)`)
}

export const MAX_NOTEBOOK_CHARACTERS = 1_000_000
export const MAX_IMPORT_BYTES = 32 * 1024 * 1024
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** A valid supported expression whose numerical error still obscures the result. */
export class PrecisionError extends Error {
  constructor() {
    super("Not enough precision to resolve this result")
    this.name = "PrecisionError"
  }
}
