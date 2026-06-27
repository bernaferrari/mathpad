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
import {
  evaluateLineStarlark,
  type MathEngineKind,
} from "@/lib/starlark/engine";

export type { MathEngineKind };

export interface MathEngineOptions {
  showSteps: boolean;
  normalizeToSI: boolean;
  /** `native` = Calca TS engine; `starlark` = starlark-rust via WASM. */
  engine?: MathEngineKind;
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
  results: Map<number, EvaluationResult>;
  errors: Map<number, string>;
  decorations: any[];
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
      engine: "native",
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

    interface CurFunc {
      name: string;
      params: string[];
      bodyLines: string[];
    }

    // Pass 1: Hoisting Functions (native only — Starlark uses `def` in cells later)
    let currentFunction: CurFunc | null = null;
    const useStarlark = this.options.engine === "starlark";

    if (!useStarlark) {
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
          } else if (text) {
            currentFunction.bodyLines.push(text);
          }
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
          return;
        }

        const inlineFn = parseFunctionDefinition(text);
        if (inlineFn) {
          this.functions[inlineFn.name.toLowerCase()] = inlineFn;
          functionLines.add(pos);
        }
      });
    }

    // Pass 2: Evaluate document top-to-bottom (paragraphs + Starlark fenced cells)
    doc.descendants((node: any, pos: number) => {
      if (node.type.name === "codeBlock" || node.type.name === "code_block") {
        const lang = (node.attrs?.language || node.attrs?.lang || "").toLowerCase()
        if (lang === "starlark" || lang === "star" || lang === "bzl") {
          this.processStarlarkCell(node.textContent, pos)
        }
        return
      }
      if (node.type.name !== "paragraph") return;
      if (functionLines.has(pos)) return;

      const text = node.textContent.trim();
      if (!text || text.startsWith("//") || text.startsWith("#")) return;

      if (useStarlark) {
        this.processStarlarkLine(text, pos);
        return;
      }

      this.processNativeLine(text, pos);
    });

    return {
      variables: this.variables,
      functions: this.functions,
      results: this.results,
      errors: this.errors,
      decorations: [],
    };
  }


  /** Fenced starlark cell: run whole block; attach result to block start pos. */
  private processStarlarkCell(source: string, pos: number) {
    const env = this.variables as Record<string, unknown>
    let lastResult: EvaluationResult | undefined
    let lastError: string | undefined
    for (const line of source.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      try {
        const { result } = evaluateLineStarlark(trimmed, env)
        if (result) lastResult = result
        lastError = undefined
      } catch (error) {
        lastError =
          error instanceof Error ? error.message : "Starlark cell error"
      }
    }
    for (const [k, v] of Object.entries(env)) {
      if (typeof v === "number" || Array.isArray(v)) {
        this.variables[k] = v as number | number[]
      } else if (typeof v === "boolean") {
        this.variables[k] = v ? 1 : 0
      }
    }
    if (lastError) this.errors.set(pos, lastError)
    else if (lastResult) this.results.set(pos, lastResult)
  }

  private processStarlarkLine(text: string, pos: number) {
    const arrowIndex = text.indexOf("=>");
    try {
      const env = this.variables as Record<string, unknown>;
      const { result } = evaluateLineStarlark(text, env);
      // Sync back numeric-friendly values
      for (const [k, v] of Object.entries(env)) {
        if (typeof v === "number" || Array.isArray(v)) {
          this.variables[k] = v as number | number[];
        } else if (typeof v === "boolean") {
          this.variables[k] = v ? 1 : 0;
        }
        // strings and other types live only in Starlark env via re-pass; keep numbers for panels
      }
      if (arrowIndex !== -1 && result) {
        this.results.set(pos, result);
      }
    } catch (error) {
      this.errors.set(
        pos,
        humanError(error),
      );
    }
  }

  private processNativeLine(text: string, pos: number) {
    const arrowIndex = text.indexOf("=>");
    const assignmentPart =
      arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim();

    const inputMatch = assignmentPart.match(
      /^([a-zA-Z_]\w*)\s*=\s*(checkbox|slider)\(([^)]*)\)$/,
    );

    if (inputMatch) {
      const [_, varName] = inputMatch;
      try {
        const result = evaluateExpression(
          assignmentPart,
          this.variables,
          false,
          this.functions,
        );
        this.variables[varName] = result.value;
      } catch {
        // Ignore input evaluation errors for now
      }
    } else {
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

        this.results.set(pos, result);
      } catch (error) {
        this.errors.set(
          pos,
          humanError(error),
        );
      }
    }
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


function humanError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error)
  if (/division by zero/i.test(msg)) return "Division by zero"
  if (/Empty/i.test(msg)) return "Empty expression"
  return msg.replace(/^Error:\s*/i, "")
}
