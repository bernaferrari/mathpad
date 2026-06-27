/**
 * Native math façade.
 * Canonical implementation lives in `lib/calculator.ts` (full Calca engine).
 * Submodules under `lib/math/*` are incremental extracts — prefer importing
 * evaluate/parse helpers from `@/lib/calculator` or this file (re-exports).
 */
export {
  evaluateExpression,
  evaluateAst,
  parseExpression,
  parseDocument,
  parseVariableAssignment,
  parseExpressionAssignment,
  parseFunctionDefinition,
  parseFunctionHeader,
  MATH_CONSTANTS,
  type EvaluationResult,
  type CustomFunctionDefinition,
  type AstNode,
  type ExecutionContext,
} from "../calculator"

// Optional modular pieces (may lag calculator — use calculator for product paths)
export * from "./lru-cache"
