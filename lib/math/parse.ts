/**
 * Parsing without the evaluator: the main thread needs the parse tree for
 * typesetting and solve steps, but evaluation itself runs in the worker.
 * Importing from here keeps the full math engine out of the UI bundle.
 */
import {
  conversionTokenCount as scanConversion,
  parseExpression as parseMathExpression,
  type Token,
  type AstNode,
  type SourceCalls,
  type SourceGroups,
  type SourceNumbers,
} from "./parser"
import { findEquationSign } from "./source"
import { expressionUnit } from "./units"

export type { AstNode, AstNodeOf, SourceCalls, SourceGroups, SourceNumbers } from "./parser"
export { isArrayNode } from "./parser"

/** Use the parser's unit vocabulary when identifying targets in shown work. */
export function conversionTokenCount(tokens: readonly Token[], index: number): number {
  return scanConversion(tokens, index, expressionUnit)
}

export function parseExpression(
  input: string,
  groups?: SourceGroups,
  calls?: SourceCalls,
  numbers?: SourceNumbers,
): AstNode {
  return parseMathExpression(input, expressionUnit, groups, calls, numbers)
}

/** Parse both sides using the same equation boundary as the numeric solver. */
export function parseEquation(source: string): { lhs: AstNode; rhs: AstNode } | null {
  const sign = findEquationSign(source)
  if (sign < 0) return null
  try {
    return { lhs: parseExpression(source.slice(0, sign).trim()), rhs: parseExpression(source.slice(sign + 1).trim()) }
  } catch {
    return null
  }
}
