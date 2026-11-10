import type { AstNode } from "./parser";
import type { ExecutionBudget } from "./limits";
export interface Step {latex: string; description: string}
export interface AlgebraResult {result: string; steps: Step[]}

export interface EvaluationResult {
  value: any;
  steps?: Step[];
  notice?: string;
  unit?: string;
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
    | "quantity";
}

export interface CustomFunctionDefinition {
  name: string;
  params: string[];
  body: string;
}

export interface Complex {
  re: number;
  im: number;
  __custom_type: "complex";
}
export interface Quantity {
  val: number;
  unit: string;
  __custom_type: "quantity";
}

export interface ExecutionContext {
  variables: any;
  diagnostics?: {numericalRoots?: boolean};
  budget?: ExecutionBudget;
  customFunctions?: any;
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: any) => any;
  opsCount: number;
  startTime: number;
  depth: number;
}

