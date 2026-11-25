import { applyVariableChange, childBindings, copyBindings, ownMetadata, readBinding, type VariableChange } from "./bindings";
import { exactEntryAt, exactIntegersIn, isCompleteExactList, isExactList, projectExactList, rememberEntries } from "./exact-collections";
import { projectRational } from "./rational";
import { isCompactExact, type ExactIntegers } from "./exact-value";
import { isRational, signOfExact } from "./symbolic-scalar";
import { buildNumericRecipe, opaqueNumber, operationRecipe, recipeFromValue, refineNumericRecipe, type ScalarMetadata } from "./numeric-recipe";
import { combineExact, combineExactLists, exactExpression, isWideInteger, projectExact, type WideInteger } from "./exact-scalar";
// =============================================================================
// Expression execution owns AST dispatch and scope. Units, operations, built-ins,
// numerical algorithms and validation are separate modules. Notebook execution
// and caching live in math-engine.ts; product imports remain @/lib/calculator.
//
// Correctness contract (test/golden_*.test.ts): the engine never returns a
// confidently wrong answer. Anything it cannot evaluate correctly throws an
// Error with a student-friendly message, surfaced as `type: "error"`.
// =============================================================================

import type { EvaluationResult, CustomFunctionDefinition, Complex, ExecutionContext } from "./types";
export type { EvaluationResult, CustomFunctionDefinition, Complex, Quantity, ExecutionContext } from "./types";
import { createBuiltins } from "./builtins";
import { derivative, integral } from "./calculus";
import { ExecutionBudget, ExecutionLimitError, PrecisionError } from "./limits";
import { assertFiniteValue as checkFinite, compareValues } from "./values";
import { parseExpression as parseMathExpression, relativePercentOperand, tokenize, type AstNode } from "./parser";
export type { AstNode } from "./parser";

import { createSolver, findEquationSign } from "./solver";
import { mapCode } from "./source";
import { answerArrowIndex } from "../notebook/lines";

import { DataFrame, GroupedDataFrame } from "../dataframe";
import { isComplex, complex, isQuantity, quantity, describe, toNum, evalBinary, factorial, negate } from "./operations";
export { nearlyEqual } from "./operations";

import { expressionUnit, resolveUnit, convertValue, unitVocabularyVersion, MATH_CONSTANTS, DYNAMIC_CONSTANTS } from "./units";
export { clearCaches, registerUnit, registerConstant, isUnitName, MATH_CONSTANTS, UNIT_CONVERSIONS } from "./units";

export const logs: string[] = [];
export function log(message: string) {
  logs.push(`${new Date().toLocaleTimeString()}: ${message}`);
}

export function getLogs(): string[] {
  return [...logs];
}

export function clearLogs(): void {
  logs.length = 0;
}

// Execution Safety
const MAX_DEPTH = 128;

function checkLimits(ctx: ExecutionContext) {
  ctx.budget ??= new ExecutionBudget();
  ctx.budget.check();
}

const {functions: FUNCTIONS, zeroArgFunctions: ZERO_ARG_FUNCTIONS} = createBuiltins({
  evaluateAst, callableFromValue,
  solve: (a: any[], ctx: any) => {
    // solve(["x + y = 10", "x - y = 4"]) — 2x2 linear system
    if (Array.isArray(a[0])) return solveLinearSystem(a[0].map(String), ctx);
    // solve(equation, variable?, guess?)
    const eq = String(a[0]);
    const targetVar = a[1] !== undefined ? String(a[1]) : undefined;
    const guess = a[2] !== undefined ? toNum(a[2], "solve") : undefined;
    const { roots, numerical } = solveForRoots(eq, ctx.variables || {}, ctx.customFunctions, targetVar, guess, ctx.budget);
    if (numerical && ctx.diagnostics) ctx.diagnostics.numericalRoots = true;
    return roots.length === 1 ? roots[0] : roots;
  },
});

// --- Calculus helpers --------------------------------------------------------

type RealFn = (x: number) => number;

function callableFromValue(v: any, ctx: any, where: string): RealFn {
  let name: string | null = null;
  if (v && typeof v === "object" && v.__customFn) name = v.__customFn;
  else if (typeof v === "string") name = v;
  if (name) {
    const fn = lookupCallable(name, ctx);
    if (fn) return fn;
    if (typeof v === "string") {
      // treat as an expression in x
      const ast = parseExpression(v);
      return (x) => toNum(evaluateAst(ast, { ...ctx, variables: childBindings(ctx.variables, ["x"], [x]) }), where);
    }
    throw new Error(`${where}: unknown function ${name}`);
  }
  throw new Error(`${where} needs a function, like ${where}(sin, 0) or ${where}(x^2, 1)`);
}

function lookupCallable(name: string, ctx: any): RealFn | null {
  const lower = name.toLowerCase();
  const custom = ctx.customFunctions?.[lower] ?? ctx.customFunctions?.[name];
  if (custom && typeof custom === "object" && Array.isArray(custom.params)) {
    if (custom.params.length !== 1) throw new Error(`${name}: calculus needs a function with exactly one parameter`);
    const ast = parsedBody(custom.body);
    return (x) =>
      toNum(
        evaluateAst(ast, {
          ...ctx,
          variables: childBindings(ctx.variables, custom.params, [x]),
          depth: (ctx.depth ?? 0) + 1,
        }),
        name,
      );
  }
  const builtin = FUNCTIONS[lower];
  if (builtin && !ZERO_ARG_FUNCTIONS.has(lower))
    return (x) => toNum(builtin([x], ctx), name);
  return null;
}

/** Callable from an unevaluated argument: f, sin, "x^2", x^2, sin(x). */
function callableFromAst(node: AstNode, ctx: ExecutionContext, where: string): RealFn {
  if (node.type === "identifier") {
    const userVal = numericProjection(readBinding(ctx.variables, node.name));
    if (userVal !== undefined && !isFunctionAlias(userVal))
      throw new Error(`${where} needs a function — ${node.name} is a value`);
    const fn = lookupCallable(isFunctionAlias(userVal) ? userVal.__customFn : node.name, ctx);
    if (fn) return fn;
    if (node.name !== "x") throw new Error(`${where}: unknown function ${node.name}`);
  }
  if (node.type === "string") return callableFromValue(node.value, ctx, where);
  // An expression in x
  return (x) =>
    toNum(evaluateAst(node, { ...ctx, variables: childBindings(ctx.variables, ["x"], [x]) }), where);
}

/** Public parser entry point, retaining the calculator's unit vocabulary. */
export function parseExpression(input: string): AstNode {
  return parseMathExpression(input, expressionUnit);
}

const bodyCache = new Map<string, AstNode>();
let bodyCacheVersion = unitVocabularyVersion;

function parsedBody(body: string): AstNode {
  if (bodyCacheVersion !== unitVocabularyVersion) {
    bodyCache.clear();
    bodyCacheVersion = unitVocabularyVersion;
  }
  const cached = bodyCache.get(body);
  if (cached) return cached;
  const ast = parseExpression(body);
  // Large bodies can still run, but they do not occupy the long-lived cache.
  if (body.length <= 4096) {
    if (bodyCache.size >= 128) {
      const oldest = bodyCache.keys().next();
      if (!oldest.done) bodyCache.delete(oldest.value);
    }
    bodyCache.set(body, ast);
  }
  return ast;
}

const DATAFRAME_METHODS = new Set(["head", "tail", "select", "filter", "sort", "groupBy", "col", "describe"]);
const isSafeProperty = (name: string) => !["constructor", "prototype", "__proto__"].includes(name);

function isFunctionAlias(value: unknown): value is {__customFn: string} {
  return !!value && typeof value === "object" && Object.hasOwn(value, "__customFn") &&
    "__customFn" in value && typeof value.__customFn === "string";
}

/** Resolve notebook functions and their aliases consistently for calls and pipes. */
function customFunction(name: string, ctx: Pick<ExecutionContext, "variables" | "customFunctions">): CustomFunctionDefinition | undefined {
  const direct = ctx.customFunctions?.[name.toLowerCase()] ?? ctx.customFunctions?.[name];
  if (direct) return direct;
  const alias = readBinding(ctx.variables, name);
  if (isFunctionAlias(alias))
    return ctx.customFunctions?.[alias.__customFn];
}

function precisionFunctions(variables: ExecutionContext["variables"], customFunctions: ExecutionContext["customFunctions"]) {
  return {
    lookup: (name: string, includeAlias: boolean) => customFunction(name, {
      variables: includeAlias ? variables : undefined, customFunctions,
    }),
    parseBody: parsedBody,
  };
}

function evaluateExact(node: AstNode, variables: ExecutionContext["variables"], budget: ExecutionBudget, customFunctions?: ExecutionContext["customFunctions"]) {
  return exactExpression(node, variables, budget, precisionFunctions(variables, customFunctions));
}

function likelyCancellation(op: string, left: unknown, right: unknown): boolean {
  if ((op !== "+" && op !== "-") || typeof left !== "number" || typeof right !== "number" ||
      !Number.isFinite(left) || !Number.isFinite(right) || left === 0 || right === 0) return false;
  const term = op === "+" ? right : -right;
  const sum = left + term;
  return Math.abs(sum) < 1e-6 * Math.max(Math.abs(left), Math.abs(term)) || sum === left || sum === term;
}

function isSignedNumberLiteral(node: AstNode): boolean {
  if (node.type === "number") return true;
  return node.type === "unary" && (node.op === "+" || node.op === "-") && isSignedNumberLiteral(node.expr);
}

function convertNode(value: any, unit: string, implicitInches: boolean): any {
  if (Array.isArray(value)) checkFinite(value);
  return convert(value);

  function convert(value: any): any {
    if (Array.isArray(value)) return value.map(convert);
    if (isQuantity(value)) {
      const target = resolveUnit(unit);
      const from = resolveUnit(value.unit);
      const destination = from?.type === "temperature difference" && target?.type === "temperature" ? `delta${target.base}` : unit;
      return quantity(convertValue(value.val, value.unit, destination), destination);
    }
    if (typeof value === "number" && resolveUnit(unit)?.type === "angle")
      return quantity(convertValue(value, "rad", unit), unit);
    if (typeof value === "number" && implicitInches) {
      // `5 in cm` → 5 inches in cm
      return quantity(convertValue(value, "in", unit), unit);
    }
    if (!resolveUnit(unit)) throw new Error(`Unknown unit: ${unit}`);
    throw new Error(
      `${describe(value)} has no unit to convert — write it with a unit, e.g. 5 km in m`,
    );
  }
}

function functionValueError(name: string): Error {
  return new Error(`${name} is a function — call it like ${name}(x)`);
}

export function evaluateAst(
  node: AstNode,
  ctx: ExecutionContext,
  item?: any,
): any {
  checkLimits(ctx);
  if (ctx.depth > MAX_DEPTH) throw new ExecutionLimitError("Stack overflow");

  switch (node.type) {
    case "number":
      return node.value;
    case "string":
      return node.value;
    case "index": {
      const obj = evaluateAst(node.object, ctx, item);
      const idx = evaluateAst(node.index, ctx, item);
      if (Array.isArray(obj)) {
        const pick = (i: any) => {
          const n = toNum(i, "List index");
          if (!Number.isInteger(n) || n < 0 || n >= obj.length)
            throw new Error(`Index ${n} is out of range (the list has ${obj.length} items, numbered from 0)`);
          return { value: obj[n], exact: exactEntryAt(obj, n) };
        };
        if (!Array.isArray(idx)) return pick(idx).value;
        const entries = idx.map(pick);
        const values = entries.map(entry => entry.value);
        rememberEntries(values, entries.map(entry => entry.exact));
        return values;
      }
      if (obj !== null && typeof obj === "object" && (typeof idx === "string" || typeof idx === "number")) {
        if (!Object.hasOwn(obj, idx) || !isSafeProperty(String(idx))) throw new Error(`No entry ${JSON.stringify(idx)}`);
        return obj[idx];
      }
      if (typeof obj === "string") {
        const n = toNum(idx, "Text index");
        if (!Number.isInteger(n) || n < 0 || n >= obj.length)
          throw new Error(`Index ${n} is out of range`);
        return obj[n];
      }
      throw new Error(`Can't index into ${describe(obj)}`);
    }
    case "object": {
      const res: any = Object.create(null);
      for (const p of node.properties) {
        res[p.key] = evaluateAst(p.value, ctx, item);
      }
      return res;
    }
    case "identifier": {
      const n = node.name,
        nl = n.toLowerCase();
      if (n === "it" && item !== undefined) return item;
      if (item && typeof item === "object" && !Object.hasOwn(item, "__custom_type")) {
        const prototype = Object.getPrototypeOf(item);
        if ((prototype === null || prototype === Object.prototype) && Object.hasOwn(item, n)) return item[n];
      }
      // User variables win over constants, units and i/e
      const value = readBinding(ctx.variables, n);
      if (value !== undefined) return numericProjection(value);
      if (node.unit) {
        const u = expressionUnit(n, true);
        if (u) return quantity(1, u);
      }
      if (DYNAMIC_CONSTANTS[n] !== undefined) return DYNAMIC_CONSTANTS[n];
      if (n === "i") return complex(0, 1);
      if (nl === "pi" || n === "π") return Math.PI;
      if (n === "e" || n === "E") return Math.E;
      if (nl === "infinity" || n === "∞") return Infinity;
      if (MATH_CONSTANTS[n] !== undefined) return MATH_CONSTANTS[n];
      if (ZERO_ARG_FUNCTIONS.has(nl)) return FUNCTIONS[nl]([], ctx);
      if (ctx.customFunctions?.[nl] || ctx.customFunctions?.[n]) return { __customFn: nl };
      if (FUNCTIONS[nl]) throw functionValueError(n);
      throw new Error(`Undefined variable: ${n}`);
    }
    case "array": {
      const entries = node.elements.map(element => {
        if (item === undefined && ctx.budget && element.type !== "array") {
          try {
            const exact = evaluateExact(element, ctx.variables, ctx.budget, ctx.customFunctions);
            if (exact && !isExactList(exact) && isRational(exact))
              return { value: projectRational(exact).value, exact };
          } catch (error) {
            if (error instanceof ExecutionLimitError) throw error;
            // Unsupported or unrepresentable entries keep their usual evaluation.
          }
        }
        return { value: evaluateAst(element, ctx, item) };
      });
      const values = entries.map(entry => entry.value);
      rememberEntries(values, entries.map(entry => entry.exact));
      return values;
    }
    case "member": {
      const obj = evaluateAst(node.object, ctx, item);
      const prop = node.property;
      if (obj === null || obj === undefined) throw new Error(`Can't read .${prop} of nothing`);
      if ((Array.isArray(obj) || obj instanceof DataFrame) && prop === "length") return obj.length;
      if (typeof obj !== "object" || !isSafeProperty(prop) || !Object.hasOwn(obj, prop))
        throw new Error(`${describe(obj)} has no property "${prop}"`);
      return obj[prop];
    }
    case "unary": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return v ? 0 : 1;
      return node.op === "-" ? negate(v) : v;
    }
    case "postfix": {
      const v = evaluateAst(node.expr, ctx, item);
      if (node.op === "!") return Array.isArray(v) ? v.map(factorial) : factorial(v);
      return evalBinary("/", v, 100);
    }
    case "convert":
      return convertNode(evaluateAst(node.expr, ctx, item), node.unit, node.keyword === "in" && isSignedNumberLiteral(node.expr));
    case "comparison": {
      let previous = evaluateAst(node.operands[0], ctx, item);
      for (let i = 0; i < node.operators.length; i++) {
        const next = evaluateAst(node.operands[i + 1], ctx, item);
        if (!compareValues(node.operators[i], previous, next, evalBinary)) return 0;
        previous = next;
      }
      return 1;
    }
    case "binary": {
      if (node.op === "&&" || node.op === "||") {
        const left = toNum(evaluateAst(node.left, ctx, item), "Logical operator");
        if (node.op === "&&" && !left) return 0;
        if (node.op === "||" && left) return 1;
        return toNum(evaluateAst(node.right, ctx, item), "Logical operator") ? 1 : 0;
      }
      const relativePercent = relativePercentOperand(node);
      if (relativePercent) {
        const base = evaluateAst(node.left, ctx, item);
        const pct = evaluateAst(relativePercent, ctx, item);
        const delta = evalBinary("*", base, evalBinary("/", pct, 100));
        if (ctx.diagnostics && likelyCancellation(node.op, base, delta)) ctx.diagnostics.cancellation = true;
        return evalBinary(node.op, base, delta);
      }
      const left = evaluateAst(node.left, ctx, item);
      const right = evaluateAst(node.right, ctx, item);
      if (ctx.diagnostics && likelyCancellation(node.op, left, right)) ctx.diagnostics.cancellation = true;
      return evalBinary(node.op, left, right);
    }
    case "call": {
      const name = node.name.toLowerCase();

      // Lazy evaluation for 'if'
      if (name === "if") {
        if (node.args.length < 2 || node.args.length > 3) throw new Error("if needs (condition, then, else)");
        const exactCondition = item === undefined && ctx.budget
          ? evaluateExact(node.args[0], ctx.variables, ctx.budget, ctx.customFunctions) : undefined;
        const cond = exactCondition && !isExactList(exactCondition) ? signOfExact(exactCondition) !== 0 : evaluateAst(node.args[0], ctx, item);
        if (cond) return evaluateAst(node.args[1], ctx, item);
        if (node.args.length < 3) throw new Error("if needs an else value: if(cond, a, b)");
        return evaluateAst(node.args[2], ctx, item);
      }

      if (["map", "filter"].includes(name)) {
        if (node.args.length !== 2) throw new Error(`${name} needs (list, expression)`);
        const list = evaluateAst(node.args[0], ctx, item);
        if (!Array.isArray(list)) throw new Error(`${name} needs a list`);
        return (list as any)[name as "map" | "filter"]((it: any) =>
          evaluateAst(node.args[1], ctx, it),
        );
      }

      const custom = customFunction(node.name, ctx);

      if (!custom && (name === "deriv" || name === "integrate")) {
        const want = name === "deriv" ? 2 : 3;
        if (node.args.length !== want)
          throw new Error(
            name === "deriv"
              ? "deriv needs (function, x), e.g. deriv(sin, 0)"
              : "integrate needs (function, from, to), e.g. integrate(sin, 0, pi)",
          );
        const f = callableFromAst(node.args[0], ctx, name);
        const nums = node.args.slice(1).map((a) => toNum(evaluateAst(a, ctx, item), name));
        return name === "deriv" ? derivative(f, nums[0]) : integral(f, nums[0], nums[1]);
      }

      // `x(3)` where x is a number variable → implicit multiplication
      const userVal = numericProjection(readBinding(ctx.variables, node.name));
      if (!custom && userVal !== undefined && !isFunctionAlias(userVal)) {
        if (typeof userVal === "number" || isQuantity(userVal) || isComplex(userVal)) {
          if (node.args.length !== 1)
            throw new Error(`${node.name} is a value, not a function`);
          return evalBinary("*", userVal, evaluateAst(node.args[0], ctx, item));
        }
        if (typeof userVal === "function")
          return userVal(node.args.map((a) => evaluateAst(a, ctx, item)), ctx);
      }

      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      const f = custom || FUNCTIONS[name];
      if (!f) throw new Error(`Unknown function: ${node.name}`);
      if (typeof f === "function") return f(args, ctx);
      return invokeCustom(f, node.name, args, ctx);
    }
    case "pipe": {
      const left = evaluateAst(node.left, ctx, item);
      if (node.right.type === "number")
        return evalBinary("%", left, evaluateAst(node.right, ctx, item));
      if (node.right.type === "call") {
        const right = node.right;
        const name = right.name.toLowerCase();
        if (["map", "filter"].includes(name)) {
          if (right.args.length !== 1) throw new Error(`${name} after a pipe needs one expression`);
          if (!Array.isArray(left)) throw new Error(`${name} needs a list`);
          return (left as any)[name as "map" | "filter"]((it: any) =>
            evaluateAst(right.args[0], ctx, it),
          );
        }
        const f = customFunction(right.name, ctx) ?? FUNCTIONS[name];
        if (!f) throw new Error(`Unknown function: ${right.name}`);
        const args = [left, ...right.args.map((a) => evaluateAst(a, ctx, item))];
        return typeof f === "function" ? f(args, ctx) : invokeCustom(f, right.name, args, ctx);
      }
      if (node.right.type === "identifier") {
        const fn = customFunction(node.right.name, ctx) ?? FUNCTIONS[node.right.name.toLowerCase()];
        if (!fn) throw new Error(`Unknown function: ${node.right.name}`);
        return typeof fn === "function" ? fn([left], ctx) : invokeCustom(fn, node.right.name, [left], ctx);
      }
      throw new Error("The right side of | must be a function");
    }
    case "invocation": {
      if (node.callee.type === "member") {
        const obj = evaluateAst(node.callee.object, ctx, item);
        const prop = node.callee.property;
        if (obj instanceof DataFrame && prop === "filter") {
          if (node.args.length !== 1) throw new Error("filter needs one row expression");
          return obj.filter((row) => Boolean(evaluateAst(node.args[0], ctx, row)));
        }
        const allowed = isSafeProperty(prop) && (Object.hasOwn(obj ?? {}, prop) ||
          (obj instanceof DataFrame && DATAFRAME_METHODS.has(prop)) ||
          (obj instanceof GroupedDataFrame && prop === "agg"));
        const func = allowed ? obj?.[prop] : undefined;
        const args = node.args.map((a) => evaluateAst(a, ctx, item));
        if (typeof func !== "function")
          throw new Error(`${describe(obj)} has no method "${prop}"`);
        // DataFrame methods take plain positional arguments
        if (obj instanceof DataFrame || obj instanceof GroupedDataFrame)
          return func.apply(obj, args);
        return func.apply(obj, [args, ctx]);
      }
      const callee = evaluateAst(node.callee, ctx, item);
      const args = node.args.map((a) => evaluateAst(a, ctx, item));
      if (typeof callee === "function") return callee(args, ctx);
      if (callee && callee.__customFn) {
        const f = ctx.customFunctions?.[callee.__customFn];
        if (f) return invokeCustom(f, callee.__customFn, args, ctx);
      }
      throw new Error(`${describe(callee)} is not a function`);
    }
  }
  throw new Error("Unsupported expression");
}

function invokeCustom(f: CustomFunctionDefinition, name: string, args: any[], ctx: ExecutionContext): any {
  if (args.length !== f.params.length)
    throw new Error(
      `${f.name || name} expects ${f.params.length} argument${f.params.length === 1 ? "" : "s"}, got ${args.length}`,
    );
  const scope = childBindings(ctx.variables, f.params, args);
  return evaluateAst(parsedBody(f.body), {
    ...ctx,
    variables: scope,
    depth: ctx.depth + 1,
  });
}

const {solveForRoots, solveLinearSystem} = createSolver({
  parseExpression, evaluateAst, evalBinary, isQuantity, isComplex, complex,
  unitIdentifier: (v) => MATH_CONSTANTS[v] === undefined && DYNAMIC_CONSTANTS[v] === undefined && !!expressionUnit(v, false),
  knownIdentifier: (v) => MATH_CONSTANTS[v] !== undefined || DYNAMIC_CONSTANTS[v] !== undefined ||
    ["i", "π", "∞"].includes(v) || v.toLowerCase() === "pi" || !!expressionUnit(v, false) || !!FUNCTIONS[v.toLowerCase()],
});

export function solveEquationDetails(eq: string, vars: any = {}, customFunctions?: any, target?: string, guess?: number) {
  return solveForRoots(eq, vars, customFunctions, target, guess);
}

/** Store a result as a variable value: converted numbers keep their unit. */
function numericProjection(value: unknown): any {
  return isWideInteger(value) ? Number(value.digits) : value;
}

function wideInteger(digits: string): WideInteger {
  return { __custom_type: "wide-integer", digits };
}

function resultToValue(r: EvaluationResult): any {
  if (r.exactInteger !== undefined) return wideInteger(r.exactInteger);
  if (r.type === "number" && r.unit && typeof r.value === "number")
    return quantity(r.value, r.unit);
  return r.value;
}

function classify(res: any): EvaluationResult["type"] {
  if (res instanceof Date) return "date";
  if (Array.isArray(res))
    return res.length > 0 && typeof res[0] === "object" && res[0] !== null &&
      !isComplex(res[0]) && !isQuantity(res[0])
      ? "table"
      : "array";
  if (res instanceof DataFrame) return "dataframe";
  if (res && res.__custom_type === "plot") return "plot";
  if (isComplex(res)) return "complex";
  if (isQuantity(res)) return "quantity";
  const t = typeof res;
  if (t === "number" || t === "string" || t === "boolean") return t;
  return "object";
}

const numericalRootNotice = "Numerical search may miss other roots";
const retainedMetadata = new WeakMap<EvaluationResult, ScalarMetadata>();

function metadataOf(result: EvaluationResult): ScalarMetadata | undefined {
  return result.exact ?? retainedMetadata.get(result);
}

export function evaluateExpression(
  expr: string,
  variables: any = {},
  showSteps = false,
  customFunctions?: any,
  budget = new ExecutionBudget(),
  capturePrecision = false,
): EvaluationResult {
  let vars = variables;
  let funcs = customFunctions;
  // Only own names belong to a notebook scope; JavaScript prototypes aren't math.
  // Engine/ScopeReader maps already satisfy this invariant. Evaluation only reads
  // these maps, so copying them on every assignment makes long notebooks quadratic.
  vars = vars && Object.getPrototypeOf(vars) === null ? vars : copyBindings(vars || {});
  funcs = funcs && Object.getPrototypeOf(funcs) === null ? funcs : Object.assign(Object.create(null), funcs || {});

  let p = expr.trim();
  if (!p) throw new Error("Empty");

  try {
    if (p.length > 100_000) throw new ExecutionLimitError("Expression is too long (max 100,000 characters)");
    // "=>" chain with assignment: var = expr => result
    const arrow = answerArrowIndex(p);
    const chainMatch = arrow < 0 ? null : p.slice(0, arrow).match(/^([a-zA-Z_]\w*)\s*=(?![=>])\s*(.+)$/);
    if (chainMatch) {
      const [, varName, lhsExpr] = chainMatch;
      const rhsExpr = p.slice(arrow + 2).trim();
      if (!rhsExpr) throw new Error("The answer chain needs an expression after =>");
      const lhsRes = evaluateExpression(lhsExpr, vars, showSteps, funcs, budget, true);
      if (lhsRes.type === "error") return lhsRes;
      const newVars = copyBindings(vars);
      applyVariableChange(newVars, [varName, resultToValue(lhsRes), metadataOf(lhsRes)]);
      const result = evaluateExpression(rhsExpr, newVars, showSteps, funcs, budget, capturePrecision);
      if (lhsRes.notice && result.type !== "error") result.notice = lhsRes.notice;
      return result;
    }

    // NLP pre-processing
    p = p.replace(/^what\s+is\s+/i, "");

    // Date NLP: "5 days from now", "3 days ago"
    const dateMatch = p.match(/^(\d+)\s+days?\s+(from\s+now|ago)$/i);
    if (dateMatch) {
      const days = Number(dateMatch[1]);
      const isAgo = dateMatch[2].toLowerCase() === "ago";
      const d = new Date();
      d.setDate(d.getDate() + (isAgo ? -days : days));
      checkFinite(d);
      return { value: d, type: "date", steps: [] };
    }

    // "days until YYYY-MM-DD"
    const untilMatch = p.match(/^days\s+until\s+(.+)$/i);
    if (untilMatch) {
      const tDate = new Date(untilMatch[1]);
      if (isNaN(tDate.getTime())) throw new Error(`Couldn't read the date "${untilMatch[1]}"`);
      const diff = tDate.getTime() - Date.now();
      return { value: Math.ceil(diff / 86400000), type: "number", steps: [] };
    }

    // Geometry NLP applies only to code, never string values.
    p = mapCode(p, (code) => {
    code = code.replace(/area\s+(?:of\s+)?rectangle\s+([\d.]+)\s+by\s+([\d.]+)/gi, "($1 * $2)");
    code = code.replace(/area\s+(?:of\s+)?circle\s+radius\s+([\d.]+)/gi, "(pi * $1^2)");
    code = code.replace(/area\s+(?:of\s+)?square\s+side\s+([\d.]+)/gi, "($1^2)");
    code = code.replace(/volume\s+(?:of\s+)?cube\s+side\s+([\d.]+)/gi, "($1^3)");
    code = code.replace(
      /volume\s+(?:of\s+)?cylinder\s+radius\s+([\d.]+)\s+height\s+([\d.]+)/gi,
      "(pi * $1^2 * $2)",
    );

      return code;
    });

    // `name = expr` / `name: expr` → value of the right-hand side
    const assign = p.match(/^([a-zA-Z_]\w*)\s*(?:=(?![=>])|:)\s*(.+)$/);
    if (assign) return evaluateExpression(assign[2], vars, showSteps, funcs, budget, capturePrecision);

    // Equation: exactly one top-level "=" → solve for the unknown
    const eqPos = findEquationSign(p);
    if (eqPos >= 0) {
      const { roots, name, numerical } = solveForRoots(p, vars, funcs, undefined, undefined, budget);
      const value = roots.length === 1 ? roots[0] : roots;
      checkFinite(value);
      const shown = roots.map((r) => (isComplex(r) ? formatComplex(r) : String(r))).join(", ");
      return {
        value,
        type: classify(value),
        ...(numerical ? {notice: numericalRootNotice} : {}),
        steps: [{ latex: `${name} = ${shown}`, description: `Solved for ${name}` }],
      };
    }

    const ast = parseExpression(p);
    let uncertain: PrecisionError | undefined;
    try {
      // A named array already carries its exact entries. Preserve its identity.
      const exact = ast.type === "identifier" && Array.isArray(readBinding(vars, ast.name))
        ? undefined : evaluateExact(ast, vars, budget, funcs);
      if (isExactList(exact)) {
        if (isCompleteExactList(exact, budget)) {
          const value = projectExactList(exact, budget);
          checkFinite(value);
          const exactIntegers = exactIntegersIn(value, budget);
          return { value, type: classify(value), steps: [], ...(exactIntegers && { exactIntegers }) };
        }
      } else if (exact) {
        const { exact: metadata, ...numeric } = projectExact(exact);
        const result: EvaluationResult = { ...numeric, type: "number", steps: [] };
        if (metadata) {
          if (isCompactExact(metadata)) result.exact = metadata;
          else retainedMetadata.set(result, metadata);
        }
        return result;
      }
    } catch (error) {
      if (!(error instanceof PrecisionError)) throw error;
      uncertain = error;
    }

    const diagnostics: NonNullable<ExecutionContext["diagnostics"]> = {};
    const ctx: ExecutionContext = {
      variables: vars,
      diagnostics,
      customFunctions: funcs,
      budget,
      evaluateAst,
      opsCount: 0,
      startTime: Date.now(),
      depth: 0,
    };

    let res: any;
    let fastError: { error: unknown } | undefined;
    try {
      res = evaluateAst(ast, ctx);
      checkFinite(res, tokenize(p).some((t) => t.type === "identifier" && /^(?:infinity|∞)$/i.test(t.value!)));
    } catch (error) {
      if (error instanceof ExecutionLimitError || !(uncertain || diagnostics.cancellation)) throw error;
      fastError = { error };
    }

    const retry = uncertain || (diagnostics.cancellation && (fastError || typeof res === "number"));
    const recipe = retry || (capturePrecision && typeof res === "number")
      ? buildNumericRecipe(ast, vars, budget, precisionFunctions(vars, funcs)) : undefined;
    if (retry && recipe) {
      const refined = refineNumericRecipe(recipe, budget);
      if (refined) {
        const result: EvaluationResult = { ...refined, type: "number", steps: [] };
        if (capturePrecision) retainedMetadata.set(result, { kind: "recipe", recipe });
        return result;
      }
    }
    if (uncertain) throw uncertain;
    if (fastError) throw fastError.error;

    const notice = diagnostics.numericalRoots ? {notice: numericalRootNotice} : {};
    // `X in unit` at the top level keeps the historical shape
    if (ast.type === "convert" && isQuantity(res))
      return { value: res.val, type: "number", unit: res.unit, steps: [], ...notice };
    const type = classify(res);
    if (type === "quantity") return { value: res, type, unit: res.unit, steps: [], ...notice };
    const exactIntegers = Array.isArray(res) ? exactIntegersIn(res, budget) : undefined;
    const result: EvaluationResult = { value: res, steps: [], type, ...notice, ...(exactIntegers && { exactIntegers }) };
    if (capturePrecision && type === "number")
      retainedMetadata.set(result, recipe ? { kind: "recipe", recipe } : opaqueNumber);
    return result;
  } catch (e: any) {
    if (e instanceof ExecutionLimitError) budget.exhausted = true;
    return { value: e?.message || "Error", type: "error", steps: [] };
  }
}

/**
 * Parse `name = expr` (or +=, -=, *=, /=, :) and evaluate `expr` against the
 * given scope. `result` carries the full evaluation so callers can surface
 * errors instead of storing the error message as the variable's value.
 * `value` keeps units: `d = 5 km in m` stores the quantity 5000 m.
 */
export function parseVariableAssignment(
  text: string,
  vars: any = {},
  funcs?: any,
  budget?: ExecutionBudget,
) {
  const m = text.match(/^([a-zA-Z_]\w*)\s*([=:](?![=>])|\+=|-=|\*=|\/=)\s*(.+)$/);
  if (!m) return null;
  try {
    const result = evaluateExpression(m[3], vars, false, funcs, budget, true);
    return {
      name: m[1],
      value: resultToValue(result),
      operator: m[2],
      result,
    };
  } catch {
    return null;
  }
}

export function parseExpressionAssignment(text: string, vars: any, funcs: any) {
  return parseVariableAssignment(text, vars, funcs);
}

/**
 * Combine an existing variable with a compound-assignment operand
 * (`x += 2 km`). Throws on invalid combinations (undefined variable,
 * division by zero, incompatible units).
 */
export function applyAssignmentOperator(prev: any, next: any, op: string): any {
  return assignmentValue(prev, next, op).value;
}

function assignmentValue(
  prev: unknown, next: unknown, op: string, left?: ScalarMetadata, right?: ScalarMetadata, budget?: ExecutionBudget,
): { value: unknown; metadata?: ScalarMetadata } {
  const bin = { "+=": "+", "-=": "-", "*=": "*", "/=": "/" }[op];
  if (!bin) return { value: next, metadata: right };
  if (prev === undefined) throw new Error(`Can't use ${op} before the variable has a value`);
  if (budget) {
    const list = combineExactLists(bin, prev, next, budget, left, right);
    if (list) {
      const value = projectExactList(list, budget);
      checkFinite(value);
      return { value };
    }
  }
  let uncertain: PrecisionError | undefined;
  try {
    const exact = combineExact(bin, prev, next, left, right);
    if (exact) return {
      value: exact.exactInteger ? wideInteger(exact.exactInteger) : exact.value,
      metadata: exact.exact,
    };
  } catch (error) {
    if (!(error instanceof PrecisionError)) throw error;
    uncertain = error;
  }
  const recipe = budget && operationRecipe(bin, recipeFromValue(prev, left), recipeFromValue(next, right));
  const a = numericProjection(prev), b = numericProjection(next);
  if (recipe && budget && (uncertain || likelyCancellation(bin, a, b))) {
    const refined = refineNumericRecipe(recipe, budget);
    if (refined) return { value: refined.value, metadata: { kind: "recipe", recipe } };
  }
  if (uncertain) throw uncertain;
  const value = evalBinary(bin, a, b);
  checkFinite(value, false);
  return { value, metadata: typeof value === "number" ? recipe ? { kind: "recipe", recipe } : opaqueNumber : undefined };
}

export function assignVariable(
  variables: Record<string, unknown>, assignment: NonNullable<ReturnType<typeof parseVariableAssignment>>, budget?: ExecutionBudget,
): VariableChange {
  const { name, value: next, operator, result } = assignment;
  const { value, metadata } = assignmentValue(variables[name], next, operator, ownMetadata(variables, name), metadataOf(result), budget);
  const change: VariableChange = metadata ? [name, value, metadata] : [name, value];
  applyVariableChange(variables, change);
  return change;
}

/** Display-only cleanup of float noise (0.1 + 0.2, sin(pi)); raw values are untouched. */
function displayNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const r = Number.isSafeInteger(n) ? n : Number(n.toPrecision(12));
  return String(Object.is(r, -0) ? 0 : r);
}

function formatComplex(c: Complex): string {
  const re = Number(displayNumber(c.re));
  const im = Number(displayNumber(c.im));
  const imStr = (v: number) => (v === 1 ? "i" : `${displayNumber(v)}i`);
  if (im === 0) return displayNumber(re);
  if (re === 0) return im < 0 ? `-${imStr(-im)}` : imStr(im);
  return `${displayNumber(re)} ${im > 0 ? "+" : "-"} ${imStr(Math.abs(im))}`;
}

function formatValue(v: unknown, exact?: string | ExactIntegers): string {
  if (typeof exact === "string") return exact;
  if (typeof v === "number") return displayNumber(v);
  if (isQuantity(v)) return `${displayNumber(v.val)} ${v.unit}`;
  if (isComplex(v)) return formatComplex(v);
  if (Array.isArray(v)) {
    const entries = v.length > 10 ? v.slice(0, 5) : v;
    const shown = entries.map((entry, i) => formatValue(entry, exact?.[i])).join(", ");
    return v.length > 10 ? `[${shown}, ... (${v.length})]` : `[${shown}]`;
  }
  if (v instanceof Date) return v.toDateString();
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function formatResult(r: any) {
  if (r.exactInteger !== undefined) return r.exactInteger;
  if (!r.value && r.value !== 0) return "";
  if (r.type === "error") return String(r.value);
  if (r.type === "plot") return "[Plot]";
  if (r.type === "table") return `[Table ${r.value.length}]`;
  if (r.type === "dataframe") return (r.value as DataFrame).toString();
  if (typeof r.value === "number" && r.unit) return `${displayNumber(r.value)} ${r.unit}`;
  return formatValue(r.value, r.exactIntegers);
}

function parseParamList(params: string): string[] {
  const values = params.trim() ? params.split(",").map((p) => p.trim()) : [];
  if (values.some((p) => !/^[a-zA-Z_]\w*$/.test(p))) throw new Error("Function parameters must be names separated by commas");
  if (new Set(values).size !== values.length) throw new Error("Function parameters must have unique names");
  return values;
}

export function parseFunctionDefinition(
  text: string,
): CustomFunctionDefinition | null {
  // Matches f(params) = body. Body can be anything including newlines.
  // `=(?![>=])` so that a call like `f(5) =>` / `f(2) == 4` is not a definition.
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=(?![>=])\s*([\s\S]+)$/);
  return m && !Object.hasOwn(FUNCTIONS, m[1].toLowerCase())
    ? { name: m[1], params: parseParamList(m[2]), body: m[3].trim() }
    : null;
}
export function parseFunctionHeader(
  text: string,
): Omit<CustomFunctionDefinition, "body"> | null {
  const m = text.match(/^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*$/);
  return m && !Object.hasOwn(FUNCTIONS, m[1].toLowerCase()) ? { name: m[1], params: parseParamList(m[2]) } : null;
}

