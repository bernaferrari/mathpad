// Math Expression Evaluator

import {
  parseExpression,
  extractVariables,
  type AstNode,
} from "./parser";
import {
  MATH_FUNCTIONS,
  complex,
  isComplex,
  type Complex,
} from "./functions";
import {
  quantity,
  isQuantity,
  getUnit,
  getConstant,
  isCurrency,
  EXCHANGE_RATES,
  type Quantity,
} from "./units";
import { LinearAlgebra } from "../matrix";

// Re-export LRUCache for use elsewhere
export { LRUCache } from "./lru-cache";

// Import LRUCache
import { LRUCache } from "./lru-cache";

// Execution limits for safety
const MAX_OPS = 50000;
const MAX_TIME_MS = 1000;
const MAX_DEPTH = 1000;

export interface ExecutionContext {
  variables: Record<string, unknown>;
  customFunctions?: Record<string, CustomFunctionDefinition>;
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: unknown) => unknown;
  opsCount: number;
  startTime: number;
  depth: number;
}

export interface CustomFunctionDefinition {
  name: string;
  params: string[];
  body: string;
}

export interface EvaluationResult {
  value: unknown;
  steps?: { latex: string; description: string }[];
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
    | "complex"
    | "quantity"
    | "array";
}

// Math constants
export const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: 2 * Math.PI,
  TAU: 2 * Math.PI,
  phi: (1 + Math.sqrt(5)) / 2,
  PHI: (1 + Math.sqrt(5)) / 2,
  true: 1,
  false: 0,
  c: 299792458, // Speed of light
  G: 6.6743e-11, // Gravitational constant
  h: 6.62607015e-34, // Planck constant
  kB: 1.380649e-23, // Boltzmann constant
  NA: 6.02214076e23, // Avogadro constant
};

class ExecutionLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecutionLimitError";
  }
}

function checkLimits(ctx: ExecutionContext): void {
  ctx.opsCount++;
  if (ctx.opsCount > MAX_OPS) {
    throw new ExecutionLimitError("Operation limit exceeded");
  }
  if (Date.now() - ctx.startTime > MAX_TIME_MS) {
    throw new ExecutionLimitError("Time limit exceeded");
  }
}

/**
 * Binary operation evaluation
 */
function evalBinary(op: string, left: unknown, right: unknown): unknown {
  // Range operator
  if (op === "..") {
    const start = Math.floor(Number(left));
    const end = Math.floor(Number(right));
    if (isNaN(start) || isNaN(end)) return [];
    const len = Math.abs(end - start) + 1;
    if (len > 2000) throw new ExecutionLimitError("Range too large (max 2000)");
    const step = end >= start ? 1 : -1;
    return Array.from({ length: len }, (_, i) => start + i * step);
  }

  // Matrix Operations
  if (
    LinearAlgebra.isMatrix(left) ||
    LinearAlgebra.isMatrix(right) ||
    LinearAlgebra.isVector(left) ||
    LinearAlgebra.isVector(right)
  ) {
    try {
      if (op === "+") return LinearAlgebra.add(left, right);
      if (op === "-") return LinearAlgebra.sub(left, right);
      if (op === "*") return LinearAlgebra.multiply(left, right);
    } catch {
      // Fall through to scalar/array operations
    }
  }

  // Array broadcasting
  if (Array.isArray(left) && Array.isArray(right)) {
    const len = Math.max(left.length, right.length);
    return Array.from({ length: len }, (_, i) =>
      evalBinary(op, left[i] ?? 0, right[i] ?? 0)
    );
  }
  if (Array.isArray(left)) {
    return left.map((v) => evalBinary(op, v, right));
  }
  if (Array.isArray(right)) {
    return right.map((v) => evalBinary(op, left, v));
  }

  // Quantity operations
  if (isQuantity(left) || isQuantity(right)) {
    const l = isQuantity(left) ? left : quantity(Number(left), "");
    const r = isQuantity(right) ? right : quantity(Number(right), "");
    const lUnit = l.unit.toLowerCase();
    const rUnit = r.unit.toLowerCase();

    if (lUnit === rUnit || !rUnit) {
      return quantity(evalBinary(op, l.val, r.val) as number, l.unit);
    }
    if (!lUnit) {
      return quantity(evalBinary(op, l.val, r.val) as number, r.unit);
    }

    const lInfo = getUnit(lUnit);
    const rInfo = getUnit(rUnit);

    if (lInfo && rInfo && lInfo.type === rInfo.type) {
      const lBaseVal = l.val * lInfo.factor;
      const rBaseVal = r.val * rInfo.factor;
      const resVal = evalBinary(op, lBaseVal, rBaseVal);
      return quantity((resVal as number) / lInfo.factor, l.unit);
    }

    if (isCurrency(lUnit) && isCurrency(rUnit)) {
      const lUsd = l.val / EXCHANGE_RATES[lUnit];
      const rUsd = r.val / EXCHANGE_RATES[rUnit];
      const resVal = evalBinary(op, lUsd, rUsd);
      return quantity((resVal as number) * EXCHANGE_RATES[lUnit], l.unit);
    }

    return NaN;
  }

  // Complex number operations
  if (isComplex(left) || isComplex(right)) {
    const l = isComplex(left) ? left : complex(Number(left), 0);
    const r = isComplex(right) ? right : complex(Number(right), 0);

    switch (op) {
      case "+":
        return complex(l.re + r.re, l.im + r.im);
      case "-":
        return complex(l.re - r.re, l.im - r.im);
      case "*":
        return complex(
          l.re * r.re - l.im * r.im,
          l.re * r.im + l.im * r.re
        );
      case "/": {
        const d = r.re * r.re + r.im * r.im;
        return d === 0
          ? NaN
          : complex(
              (l.re * r.re + l.im * r.im) / d,
              (l.im * r.re - l.re * r.im) / d
            );
      }
      case "^": {
        if (r.im === 0) {
          const mag = Math.pow(l.re * l.re + l.im * l.im, r.re / 2);
          const arg = Math.atan2(l.im, l.re) * r.re;
          return complex(mag * Math.cos(arg), mag * Math.sin(arg));
        }
        return NaN;
      }
      case "==":
        return l.re === r.re && l.im === r.im ? 1 : 0;
      default:
        return NaN;
    }
  }

  // Scalar operations
  const l = Number(left);
  const r = Number(right);

  switch (op) {
    case "+":
      return l + r;
    case "-":
      return l - r;
    case "*":
      return l * r;
    case "/":
      if (r === 0) throw new Error("Division by zero");
      return l / r;
    case "^":
      return Math.pow(l, r);
    case "%":
      return l % r;
    case "mod":
      return l % r;
    case ">":
      return l > r ? 1 : 0;
    case "<":
      return l < r ? 1 : 0;
    case ">=":
      return l >= r ? 1 : 0;
    case "<=":
      return l <= r ? 1 : 0;
    case "==":
      return l === r ? 1 : 0;
    case "!=":
      return l !== r ? 1 : 0;
    case "&&":
      return l && r ? 1 : 0;
    case "||":
      return l || r ? 1 : 0;
    case "xor":
      return (l && !r) || (!l && r) ? 1 : 0;
    default:
      return 0;
  }
}

/**
 * Evaluate an AST node in the given context
 */
export function evaluateAst(
  node: AstNode,
  ctx: ExecutionContext,
  item?: unknown
): unknown {
  checkLimits(ctx);

  if (ctx.depth > MAX_DEPTH) {
    throw new ExecutionLimitError("Stack overflow");
  }

  switch (node.type) {
    case "number":
      return node.value;

    case "string":
      return node.value;

    case "identifier": {
      const n = node.name;
      const nl = n.toLowerCase();

      // Check item context first (for map/filter)
      if (item && typeof item === "object" && n in (item as object)) {
        return (item as Record<string, unknown>)[n];
      }

      // Special identifiers
      if (n === "it") return item;
      if (n === "i") return complex(0, 1);
      if (nl === "pi" || n === "π") return Math.PI;
      if (nl === "e") return Math.E;
      if (nl === "infinity" || n === "∞") return Infinity;

      // Constants
      const dynConst = getConstant(n);
      if (dynConst !== undefined) return dynConst;

      // Units
      const unitInfo = getUnit(nl);
      if (unitInfo) return quantity(1, nl);

      // Currency
      if (isCurrency(nl)) return quantity(1, nl);

      // Currency symbols
      if (n === "$") return quantity(1, "usd");
      if (n === "€") return quantity(1, "eur");
      if (n === "£") return quantity(1, "gbp");

      // Built-in functions that can be called without parens
      const func = MATH_FUNCTIONS[nl];
      if (func && ["today", "now", "yesterday", "tomorrow"].includes(nl)) {
        return func([], ctx);
      }

      // Custom function reference
      if (ctx.customFunctions?.[nl]) {
        return { __customFn: nl };
      }

      // Variable lookup
      return ctx.variables[n] ?? MATH_CONSTANTS[n] ?? 0;
    }

    case "array":
      return node.elements.map((e) => evaluateAst(e, ctx, item));

    case "object": {
      const res: Record<string, unknown> = {};
      for (const p of node.properties) {
        res[p.key] = evaluateAst(p.value, ctx, item);
      }
      return res;
    }

    case "member": {
      const obj = evaluateAst(node.object, ctx, item);
      return obj?.[node.property as keyof typeof obj];
    }

    case "index": {
      const obj = evaluateAst(node.object, ctx, item);
      const idx = evaluateAst(node.index, ctx, item);

      if (Array.isArray(obj)) {
        if (Array.isArray(idx)) {
          return idx.map((i) => obj[i as number]);
        }
        return obj[idx as number];
      }

      if (typeof idx === "string") {
        return (obj as Record<string, unknown>)?.[idx];
      }

      return obj?.[idx as keyof typeof obj];
    }

    case "unary": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return v ? 0 : 1;
      return node.op === "-"
        ? Array.isArray(v)
          ? v.map((x) => -x)
          : -(v as number)
        : v;
    }

    case "binary":
      return evalBinary(
        node.op,
        evaluateAst(node.left, ctx, item),
        evaluateAst(node.right, ctx, item)
      );

    case "call": {
      const name = node.name.toLowerCase();

      // Lazy evaluation for 'if'
      if (name === "if") {
        const cond = evaluateAst(node.args[0], ctx, item);
        if (cond) return evaluateAst(node.args[1], ctx, item);
        return evaluateAst(node.args[2], ctx, item);
      }

      // Higher-order functions
      if (name === "map" || name === "filter") {
        const list = evaluateAst(node.args[0], ctx, item);
        if (!Array.isArray(list)) return [];

        return (list as unknown[])[name]((it: unknown) =>
          evaluateAst(node.args[1], ctx, it)
        );
      }

      const args = node.args.map((a) => evaluateAst(a, ctx, item));

      // Check custom functions first
      const customFunc = ctx.customFunctions?.[name];
      if (customFunc) {
        const scope = { ...ctx.variables };
        customFunc.params.forEach((p, i) => {
          scope[p] = args[i];
        });

        return evaluateAst(parseExpression(customFunc.body), {
          ...ctx,
          variables: scope,
          depth: ctx.depth + 1,
        });
      }

      // Built-in functions
      const builtIn = MATH_FUNCTIONS[name];
      if (builtIn) {
        return builtIn(args, ctx);
      }

      return 0;
    }

    case "pipe": {
      const left = evaluateAst(node.left, ctx, item);

      // Modulo shorthand: value | 10 -> value % 10
      if (node.right.type === "number") {
        return evalBinary("%", left, evaluateAst(node.right, ctx, item));
      }

      // Function call with piped argument
      if (node.right.type === "call") {
        const name = node.right.name.toLowerCase();

        if (name === "map" || name === "filter") {
          if (!Array.isArray(left)) return [];
          return (left as unknown[])[name]((it: unknown) =>
            evaluateAst((node.right as { args: AstNode[] }).args[0], ctx, it)
          );
        }

        const func = MATH_FUNCTIONS[name];
        if (func) {
          const args = node.right.args.map((a) => evaluateAst(a, ctx, item));
          return func([left, ...args], ctx);
        }
        return left;
      }

      // Simple function reference
      if (node.right.type === "identifier") {
        const func = MATH_FUNCTIONS[node.right.name.toLowerCase()];
        if (func) return func([left], ctx);
        return left;
      }

      return left;
    }

    case "invocation": {
      if (node.callee.type === "member") {
        const obj = evaluateAst(node.callee.object, ctx, item);
        const func = (obj as Record<string, unknown> | undefined)?.[
          node.callee.property
        ] as ((...a: unknown[]) => unknown) | undefined;
        const args = node.args.map((a) => evaluateAst(a, ctx, item));

        if (typeof func === "function") {
          return func.apply(obj, [args, ctx]);
        }
        return undefined;
      }

      const callee = evaluateAst(node.callee, ctx, item);
      const args = node.args.map((a) => evaluateAst(a, ctx, item));

      if (typeof callee === "function") {
        return callee(args, ctx);
      }

      return undefined;
    }

    default:
      return undefined;
  }
}

/**
 * Main evaluation function
 */
export function evaluateExpression(
  expr: string,
  variables: Record<string, unknown> = {},
  showSteps = false,
  customFunctions?: Record<string, CustomFunctionDefinition>
): EvaluationResult {
  // Support context object as second argument
  let vars = variables;
  let funcs = customFunctions;
  if (variables && typeof variables === "object" && "customFunctions" in variables) {
    vars = (variables as { variables: Record<string, unknown> }).variables || {};
    funcs = (variables as { customFunctions: Record<string, CustomFunctionDefinition> }).customFunctions;
  }

  let p = expr.trim();
  if (!p) throw new Error("Empty expression");

  try {
    // NLP Pre-processing
    p = p.replace(/(\d+(?:\.\d+)?)%\s*of\s*/gi, "($1/100) * ");
    p = p.replace(/^what\s+is\s+/i, "");
    p = p.replace(/(\d+(?:\.\d+)?)%\s*tip\s*on\s*/gi, "($1/100) * ");
    p = p.replace(/(\d+(?:\.\d+)?)%(?![\w%])/g, "($1/100)");

    // Date NLP
    const dateMatch = p.match(/^(\d+)\s+days?\s+(from\s+now|ago)$/i);
    if (dateMatch) {
      const days = Number(dateMatch[1]);
      const isAgo = dateMatch[2].toLowerCase() === "ago";
      const d = new Date();
      d.setDate(d.getDate() + (isAgo ? -days : days));
      return { value: d, type: "date", steps: [] };
    }

    const untilMatch = p.match(/^days\s+until\s+(.+)$/i);
    if (untilMatch) {
      const tStr = untilMatch[1];
      const tDate = new Date(tStr);
      if (!isNaN(tDate.getTime())) {
        const diff = tDate.getTime() - Date.now();
        const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
        return { value: days, type: "number", steps: [] };
      }
    }

    // Geometry NLP
    p = p.replace(
      /area\s+(?:of\s+)?rectangle\s+([\d.]+)\s+by\s+([\d.]+)/gi,
      "$1 * $2"
    );
    p = p.replace(/area\s+(?:of\s+)?circle\s+radius\s+([\d.]+)/gi, "pi * $1^2");
    p = p.replace(/area\s+(?:of\s+)?square\s+side\s+([\d.]+)/gi, "$1^2");
    p = p.replace(/volume\s+(?:of\s+)?cube\s+side\s+([\d.]+)/gi, "$1^3");

    // Parse and evaluate
    const ast = parseExpression(p);

    const ctx: ExecutionContext = {
      variables: vars,
      customFunctions: funcs,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    };

    const res = evaluateAst(ast, ctx);

    // Determine type
    let type: EvaluationResult["type"] = typeof res as EvaluationResult["type"];

    if (res instanceof Date) type = "date";
    if (Array.isArray(res)) {
      type =
        res.length > 0 && typeof res[0] === "object" && res[0] !== null
          ? "table"
          : "array";
    }
    if (res && typeof res === "object") {
      if ("__custom_type" in res) {
        const customType = (res as { __custom_type: string }).__custom_type;
        if (customType === "plot") type = "plot";
        if (customType === "quantity") type = "quantity";
        if (customType === "complex") type = "complex";
      }
    }

    return { value: res, steps: [], type };
  } catch (e) {
    return {
      value: e instanceof Error ? e.message : "Error",
      type: "error",
      steps: [],
    };
  }
}
