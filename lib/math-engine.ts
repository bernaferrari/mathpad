import {
  evaluateExpression,
  parseExpressionAssignment,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
} from "@/lib/calculator";
import type {
  CustomFunctionDefinition,
  EvaluationResult,
} from "@/lib/calculator";

export interface MathEngineOptions {
  showSteps: boolean;
  normalizeToSI: boolean;
}

export interface MathBlock {
  type: "variable" | "expression" | "function" | "plot" | "error";
  line: number;
  content: string;
  result?: EvaluationResult | number | string;
  error?: string;
}

export interface ProcessedDocument {
  variables: Record<string, number | number[]>;
  functions: Record<string, CustomFunctionDefinition>;
  results: Map<number, EvaluationResult>; // line number -> result
  errors: Map<number, string>; // line number -> error message
  decorations: any[]; // We'll keep this generic or define a structure similar to what Tiptap expects if we want to return raw data for decorations
}

export class MathEngine {
  private variables: Record<string, number | number[]> = {};
  private functions: Record<string, CustomFunctionDefinition> = {};
  private results: Map<number, EvaluationResult> = new Map();
  private errors: Map<number, string> = new Map();

  constructor(
    private options: MathEngineOptions = {
      showSteps: false,
      normalizeToSI: false,
    },
  ) {}

  public process(
    doc: any, // ProseMirror Node
  ): ProcessedDocument {
    this.variables = {};
    this.functions = {};
    this.results = new Map();
    this.errors = new Map();

    const functionLines = new Set<number>();
    const nodes: { node: any; pos: number }[] = [];

    // Collect all paragraph nodes first to avoid repeated traversal if possible,
    // but ProseMirror's descendants is efficient enough.
    // implementation matches the original 2-pass approach.

    interface CurFunc {
      name: string;
      params: string[];
      bodyLines: string[];
    }

    // Pass 1: Hoisting Functions
    let currentFunction: CurFunc | null = null;

    doc.descendants((node: any, pos: number) => {
      if (node.type.name !== "paragraph") return;
      const text = node.textContent.trim();

      if (currentFunction) {
        functionLines.add(pos);
        if (text.toLowerCase() === "end") {
          const body = currentFunction.bodyLines.join(" ").trim();
          if (body) {
            this.functions[currentFunction.name.toLowerCase()] = {
              name: currentFunction.name,
              params: currentFunction.params,
              body,
            };
          }
          currentFunction = null;
        } else if (text && !text.startsWith("//") && !text.startsWith("#")) {
          currentFunction.bodyLines.push(text);
        }
        return;
      }

      if (!text || text.startsWith("//") || text.startsWith("#")) return;

      const singleLine = parseFunctionDefinition(text);
      if (singleLine) {
        this.functions[singleLine.name.toLowerCase()] = singleLine;
        functionLines.add(pos);
        return;
      }

      const header = parseFunctionHeader(text);
      if (header) {
        currentFunction = {
          name: header.name,
          params: header.params,
          bodyLines: [],
        };
        functionLines.add(pos);
      }
    });

    // Handle unclosed function at end of doc
    if (currentFunction) {
      // @ts-ignore
      const body = currentFunction.bodyLines.join(" ").trim();
      if (body) {
        // @ts-ignore
        this.functions[currentFunction.name.toLowerCase()] = {
          // @ts-ignore
          name: currentFunction.name,
          // @ts-ignore
          params: currentFunction.params,
          body,
        };
      }
    }

    // Pass 2: Linear Execution
    doc.descendants((node: any, pos: number) => {
      if (node.type.name !== "paragraph") return;
      if (functionLines.has(pos)) return;

      const fullText = node.textContent;
      const text = fullText.trim();

      if (!text || text.startsWith("//") || text.startsWith("#")) return;

      const arrowIndex = text.indexOf("=>");
      const assignmentPart =
        arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim();

      // Inputs (Checkbox/Slider) - these are side effects we still need to handle,
      // but strictly speaking the "Evaluation" part returns the current value.
      // The original code mutated `runningVariables` in place.

      const inputMatch = assignmentPart.match(
        /^([a-zA-Z_]\w*)\s*=\s*(checkbox|slider)\(([^)]*)\)$/,
      );

      if (inputMatch) {
        const [_, varName, inputType, argsStr] = inputMatch;
        try {
          // We evaluate strictly to get the value, side-effects of UI rendering handled by caller via decorations
          const result = evaluateExpression(
            assignmentPart,
            this.variables,
            false,
            this.functions,
          );
          this.variables[varName] = result.value;
          // We don't store a "Result" for inputs unless requested?
          // Actually inputs usually don't have '=>' but if they did we'd want the value.
        } catch (e) {
          // Ignore input evaluation errors for now
        }
      } else {
        // Variable Assignments
        const varAssignment = parseVariableAssignment(assignmentPart);
        if (varAssignment) {
          const prevValue = this.variables[varAssignment.name];
          const newValue = this.applyOperator(
            prevValue,
            varAssignment.value,
            varAssignment.operator,
          );
          this.variables[varAssignment.name] = newValue;
        } else {
          // Expression Assignments (e.g. x = y + 2)
          const exprAssignment = parseExpressionAssignment(
            assignmentPart,
            this.variables,
            this.functions,
          );
          if (exprAssignment) {
            const prevValue = this.variables[exprAssignment.name];
            const newValue = this.applyOperator(
              prevValue,
              exprAssignment.value,
              exprAssignment.operator,
            );
            this.variables[exprAssignment.name] = newValue;
          }
        }
      }

      // Explicit Evaluation (=>)
      if (arrowIndex !== -1) {
        const expression = text.slice(0, arrowIndex).trim();
        try {
          let evalExpr = expression;
          const assignMatch = expression.match(
            /^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/,
          );
          if (assignMatch) evalExpr = assignMatch[1];

          const result = evaluateExpression(
            evalExpr,
            this.variables,
            this.options.showSteps,
            this.functions,
          );

          // Store result for this line/pos
          // We use 'pos' as the identifier for the line's start position
          this.results.set(pos, result);
        } catch (error) {
          this.errors.set(
            pos,
            error instanceof Error ? error.message : "Invalid expression",
          );
        }
      }
    });

    return {
      variables: this.variables,
      functions: this.functions,
      results: this.results,
      errors: this.errors,
      decorations: [], // Caller will generate decorations based on results/errors
    };
  }

  private applyOperator(prev: any, next: any, op: string): any {
    if (op === "=" || op === ":") return next;
    const p = typeof prev === "number" ? prev : 0;
    const n = typeof next === "number" ? next : 0;
    switch (op) {
      case "+=":
        return p + n;
      case "-=":
        return p - n;
      case "*=":
        return p * n;
      case "/=":
        return n === 0 ? p : p / n;
      default:
        return next;
    }
  }
}
