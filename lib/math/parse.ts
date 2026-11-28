/**
 * Parsing without the evaluator: the main thread needs the parse tree for
 * typesetting and solve steps, but evaluation itself runs in the worker.
 * Importing from here keeps the full math engine out of the UI bundle.
 */
import { parseExpression as parseMathExpression, type AstNode } from "./parser";
import { expressionUnit } from "./units";

export type { AstNode } from "./parser";

export function parseExpression(input: string): AstNode {
  return parseMathExpression(input, expressionUnit);
}
