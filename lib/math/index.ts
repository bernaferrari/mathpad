// Math Library - Modular exports

export * from "./parser";
export * from "./units";
export * from "./functions";
export * from "./evaluator";
export * from "./lru-cache";

// Re-export commonly used types and functions
export type { AstNode, Token, TokenType } from "./parser";
export type { EvaluationResult, ExecutionContext, CustomFunctionDefinition } from "./evaluator";
export type { Quantity, UnitInfo } from "./units";
export type { Complex } from "./functions";

export { parseExpression, tokenize, extractVariables } from "./parser";
export { evaluateExpression, evaluateAst, MATH_CONSTANTS } from "./evaluator";
export {
  UNIT_CONVERSIONS,
  EXCHANGE_RATES,
  quantity,
  isQuantity,
  convertUnit,
  parseUnitConversion,
  registerUnit,
  registerConstant,
} from "./units";
export {
  MATH_FUNCTIONS,
  complex,
  isComplex,
} from "./functions";
