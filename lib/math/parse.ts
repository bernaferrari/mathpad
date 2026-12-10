/**
 * Parsing without the evaluator: the main thread needs the parse tree for
 * typesetting and solve steps, but evaluation itself runs in the worker.
 * Importing from here keeps the full math engine out of the UI bundle.
 */
import {
  parseExpression as parseMathExpression,
  type AstNode,
  type SourceCalls,
  type SourceGroups,
  type SourceNumbers,
} from "./parser"
import { expressionUnit } from "./units"

export type { AstNode, AstNodeOf, SourceCalls, SourceGroups, SourceNumbers } from "./parser"
export { isArrayNode } from "./parser"

export function parseExpression(
  input: string,
  groups?: SourceGroups,
  calls?: SourceCalls,
  numbers?: SourceNumbers,
): AstNode {
  return parseMathExpression(input, expressionUnit, groups, calls, numbers)
}
