import { tokenize, type AstNode } from "./parser"
import { polynomialCoefficients, linearCoefficients } from "./polynomial"
import { ExecutionBudget, ExecutionLimitError } from "./limits"
import { assertFiniteValue as checkFinite } from "./values"
import type { Complex, ExecutionContext, Quantity } from "./types"

interface SolverRuntime {
  parseExpression: (source: string) => AstNode
  evaluateAst: (node: AstNode, context: ExecutionContext) => any
  evalBinary: (operator: string, left: any, right: any) => any
  isQuantity: (value: any) => value is Quantity
  complex: (re: number, im: number) => Complex
  toNum: (value: any, where: string) => number
  knownIdentifier: (name: string) => boolean
}

// --- Equation solving --------------------------------------------------------

/** Index of the single top-level `=` (not ==, !=, <=, >=, =>) or -1. */
export function findEquationSign(s: string): number {
  let found = -1;
  let quote: string | null = null;
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (quote) {
      if (ch === "\\") k++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "#" || (ch === "/" && s[k + 1] === "/")) {
      while (k < s.length && s[k] !== "\n") k++;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === "=" && depth === 0) {
      const prev = s[k - 1], nxt = s[k + 1];
      if (nxt === "=" || nxt === ">" || prev === "=" || prev === "!" || prev === "<" || prev === ">")
        continue;
      if (found !== -1) return -2; // more than one
      found = k;
    }
  }
  return found;
}


export function createSolver({parseExpression, evaluateAst, evalBinary, isQuantity, complex, toNum, knownIdentifier}: SolverRuntime) {
function unknownsIn(src: string, vars: any, funcs: any): string[] {
  const tokens = tokenize(src);
  const out = new Set<string>();
  tokens.forEach((t, k) => {
    if (t.type !== "identifier") return;
    const v = t.value!;
    if (tokens[k + 1]?.type === "lparen") return; // function call
    if (vars && Object.hasOwn(vars, v) && vars[v] !== undefined) return;
    if (knownIdentifier(v) || funcs?.[v.toLowerCase()]) return;
    out.add(v);
  });
  return [...out];
}

function unknownsInNode(node: AstNode, target: string): boolean {
  if (node.type === "identifier") return node.name === target;
  return Object.values(node).some((value) => {
    if (Array.isArray(value)) return value.some((child) => child && typeof child === "object" && unknownsInNode(child, target));
    return value && typeof value === "object" && unknownsInNode(value, target);
  });
}

function cleanRoot(r: number): number {
  const rounded = Math.round(r);
  if (rounded !== 0 && Math.abs(r - rounded) < 1e-12 * Math.abs(r)) return rounded;
  return Number(r.toPrecision(12));
}

/**
 * Solve `lhs = rhs` for one unknown. Exact for linear/quadratic equations,
 * numeric (bracketing + bisection) otherwise. Throws when there's no real
 * solution or the equation isn't solvable in one unknown.
 */
function solveForRoots(
  eq: string,
  vars: any,
  funcs: any,
  explicitTarget?: string,
  guess?: number,
  budget = new ExecutionBudget(),
): { roots: (number | Complex)[]; name: string } {
  const pos = findEquationSign(eq);
  if (pos < 0) throw new Error(`"${eq}" isn't an equation — it needs exactly one "="`);
  const lhsSrc = eq.slice(0, pos), rhsSrc = eq.slice(pos + 1);
  if (!lhsSrc.trim() || !rhsSrc.trim()) throw new Error("The equation needs something on both sides of =");

  let target = explicitTarget;
  if (!target) {
    const allNames = [...new Set([...unknownsIn(lhsSrc, {}, funcs), ...unknownsIn(rhsSrc, {}, funcs)])];
    const unknowns = allNames.includes("x") ? ["x"] : allNames.filter((n) => vars[n] === undefined);
    if (!unknowns.length && allNames.length === 1) unknowns.push(allNames[0]);
    if (unknowns.length === 0) throw new Error("The equation has no unknown to solve for");
    if (unknowns.length > 1)
      throw new Error(`Can only solve for one unknown (found ${unknowns.join(", ")})`);
    target = unknowns[0];
  }
  const lhs = parseExpression(lhsSrc), rhs = parseExpression(rhsSrc);
  const baseCtx: ExecutionContext = {
    variables: vars,
    customFunctions: funcs,
    budget,
    evaluateAst,
    opsCount: 0,
    startTime: Date.now(),
    depth: 0,
  };
  const f = (x: number): number => {
    const ctx = { ...baseCtx, variables: { ...vars, [target!]: x }, opsCount: 0 };
    const l = evaluateAst(lhs, ctx), r = evaluateAst(rhs, ctx);
    const d = evalBinary("-", l, r);
    if (isQuantity(d)) return d.val;
    if (typeof d !== "number") throw new Error("solve works with plain numbers");
    return d;
  };
  const safe = (x: number): number => {
    budget.check();
    try {
      return f(x);
    } catch (e: any) {
      if (e instanceof ExecutionLimitError || /plain numbers|Undefined variable|Unknown function/.test(e?.message)) throw e;
      return NaN;
    }
  };
  const name = target;

  const constant = (node: AstNode): number | null => {
    if (unknownsInNode(node, name)) return null;
    try { const v = evaluateAst(node, baseCtx); return typeof v === "number" && Number.isFinite(v) ? v : null; }
    catch (error) { if (error instanceof ExecutionLimitError) throw error; return null; }
  };
  const rightConstant = constant(rhs);
  if (lhs.type === "binary" && lhs.op === "^" && rightConstant === 0) {
    const power = constant(lhs.right);
    if (power !== null && power > 0) {
      const coefficients = polynomialCoefficients(lhs.left, name, constant);
      if (coefficients?.length === 2 && coefficients[1] !== 0)
        return {roots: [cleanRoot(-coefficients[0] / coefficients[1])], name};
    }
  }
  if (lhs.type === "call" && lhs.args.length === 1 && rightConstant !== null &&
      lhs.args[0].type === "identifier" && lhs.args[0].name === name) {
    const functionName = lhs.name.toLowerCase();
    if ((functionName === "asin" && Math.abs(rightConstant) > Math.PI/2) ||
        (functionName === "acos" && (rightConstant < 0 || rightConstant > Math.PI)) ||
        (functionName === "atan" && Math.abs(rightConstant) >= Math.PI/2) ||
        (functionName === "sqrt" && rightConstant < 0) ||
        (["sin", "cos"].includes(functionName) && Math.abs(rightConstant) > 1))
      throw new Error("No real solutions");
    const inverse: Record<string, (x: number) => number> = {ln: Math.exp, log: (x) => 10 ** x, exp: Math.log, asin: Math.sin, acos: Math.cos, atan: Math.tan, sqrt: (x) => x*x};
    const invert = inverse[lhs.name.toLowerCase()];
    if (invert && (lhs.name.toLowerCase() !== "exp" || rightConstant > 0)) {
      const root = invert(rightConstant);
      if (Number.isFinite(root) && Math.abs(safe(root)) <= 1e-10 * Math.max(1, Math.abs(rightConstant)))
        return {roots: [root], name};
    }
  }

  // 1) Derive polynomial coefficients from syntax; sampling can mistake oscillations for constants.
  const coefficients = polynomialCoefficients({type: "binary", op: "-", left: lhs, right: rhs}, target, (node) => {
    try {
      const value = evaluateAst(node, baseCtx);
      return typeof value === "number" ? value : null;
    } catch (error) { if (error instanceof ExecutionLimitError) throw error; return null; }
  });
  if (coefficients) {
    const [rawC = 0, rawB = 0, rawA = 0] = coefficients;
    if (rawA === 0) {
      if (rawB === 0) {
        if (rawC === 0) throw new Error(`Every value of ${name} is a solution`);
        throw new Error("No solution — the two sides can never be equal");
      }
      const root = -rawC / rawB;
      if (!Number.isFinite(root) || root === 0 && rawC !== 0) throw new Error("The solution is outside the representable numeric range");
      return {roots: [cleanRoot(root)], name};
    }
    if (rawB === 0) {
      if (rawC === 0) return {roots: [0], name};
      // Taking square roots first avoids overflowing or underflowing c/a.
      const magnitude = Math.sqrt(Math.abs(rawC)) / Math.sqrt(Math.abs(rawA));
      if (!Number.isFinite(magnitude) || magnitude === 0) throw new Error("The solutions are outside the representable numeric range");
      if (Math.sign(rawA) === Math.sign(rawC)) return {roots: [complex(0, -cleanRoot(magnitude)), complex(0, cleanRoot(magnitude))], name};
      const roots = [-cleanRoot(magnitude), cleanRoot(magnitude)];
      if (guess !== undefined) {
        roots.sort((a,b) => Math.abs(a - guess) - Math.abs(b - guess));
        return {roots: [roots[0]], name};
      }
      return {roots, name};
    }
    const coefficientScale = Math.max(...coefficients.map(Math.abs)) || 1;
    const scaled = coefficients.map((v) => v / coefficientScale);
    if (scaled.some((value, i) => value === 0 && coefficients[i] !== 0)) throw new Error("The coefficient scales exceed numeric precision — rescale the equation");
    const [c = 0, b = 0, a = 0] = scaled;
    const disc = b * b - 4 * a * c;
    if (disc === 0)
      return { roots: [cleanRoot(-b / (2 * a))], name };
    if (disc < 0) {
      const re = cleanRoot(-b / (2 * a)), im = cleanRoot(Math.sqrt(-disc) / (2 * Math.abs(a)));
      return { roots: [complex(re, -im), complex(re, im)], name };
    }
    const sq = Math.sqrt(disc);
    const qv = -(b + (b >= 0 ? sq : -sq)) / 2;
    const roots = [qv / a, c / qv].map(cleanRoot).sort((x, y) => x - y);
    if (guess !== undefined) {
      roots.sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess));
      return { roots: [roots[0]], name };
    }
    return { roots, name };
  }

  // 2) Numeric root finding
  const isRoot = (x: number) => {
    const y = safe(x);
    const scope = {...baseCtx, variables: {...vars, [name]: x}};
    try {
      const l = toNum(evaluateAst(lhs, scope), "solve"), r = toNum(evaluateAst(rhs, scope), "solve");
      return Number.isFinite(y) && Math.abs(y) <= 1e-10 * Math.max(Number.MIN_VALUE, Math.abs(l), Math.abs(r));
    } catch (error) { if (error instanceof ExecutionLimitError) throw error; return false; }
  };
  const bisect = (lo: number, hi: number, flo: number): number | null => {
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      const fm = safe(mid);
      if (!Number.isFinite(fm)) return null;
      if (fm === 0 || hi - lo <= 1e-15 * Math.max(1, Math.abs(mid))) {
        lo = hi = mid;
        break;
      }
      if (Math.sign(fm) === Math.sign(flo)) {
        lo = mid;
        flo = fm;
      } else hi = mid;
    }
    const r = (lo + hi) / 2;
    // reject sign changes across poles (e.g. 1/x, tan)
    const fr = safe(r);
    if (!Number.isFinite(fr) || !isRoot(r)) return null;
    return r;
  };

  if (guess !== undefined) {
    // Secant from the guess, verified
    let x0 = guess, x1 = guess + (Math.abs(guess) > 1 ? guess * 1e-3 : 1e-3);
    for (let k = 0; k < 100; k++) {
      const y0 = safe(x0), y1 = safe(x1);
      if (!Number.isFinite(y0) || !Number.isFinite(y1)) break;
      if (y1 === 0) break;
      if (y1 === y0) break;
      const x2 = x1 - (y1 * (x1 - x0)) / (y1 - y0);
      x0 = x1;
      x1 = x2;
      if (Math.abs(x1 - x0) <= 1e-14 * Math.max(1, Math.abs(x1))) break;
    }
    if (Number.isFinite(x1) && isRoot(x1)) return { roots: [cleanRoot(x1)], name };
  }

  const grid = new Set<number>();
  for (let k = -2000; k <= 2000; k++) grid.add(k / 100); // -20..20
  for (let k = -1000; k <= 1000; k++) grid.add(k); // -1000..1000
  for (const p of [1e4, 1e5, 1e6, 1e7]) {
    grid.add(p);
    grid.add(-p);
  }
  const xs = [...grid].sort((p, q2) => p - q2);
  const found: number[] = [];
  const addRoot = (r: number) => {
    if (!found.some((x) => Math.abs(x - r) <= 1e-7 * Math.max(1, Math.abs(r)))) found.push(r);
  };
  let prevX = xs[0], prevY = safe(prevX);
  if (prevY === 0) addRoot(prevX);
  for (let k = 1; k < xs.length; k++) {
    const x = xs[k], y = safe(x);
    if (y === 0) addRoot(x);
    else if (Number.isFinite(y) && Number.isFinite(prevY) && prevY !== 0 && Math.sign(y) !== Math.sign(prevY)) {
      const r = bisect(prevX, x, prevY);
      if (r !== null) addRoot(r);
    }
    prevX = x;
    prevY = y;
    if (found.length > 20) break;
  }
  if (found.length > 10)
    throw new Error(
      `Too many solutions to list — give a starting guess: solve("${eq.trim()}", "${name}", 1)`,
    );
  if (!found.length) throw new Error("No root located in the search range — this does not prove there is no real solution. Try solve(equation, variable, guess).");
  let roots = found.map(cleanRoot).sort((p, q2) => p - q2);
  if (guess !== undefined) {
    roots.sort((p, q2) => Math.abs(p - guess) - Math.abs(q2 - guess));
    roots = [roots[0]];
  }
  return { roots, name };
}

/** 2×2 linear system, any two unknowns. Returns "x = 5, y = 0". */
function solveLinearSystem(eqs: string[], ctx: any): string {
  if (eqs.length !== 2) throw new Error("solve can handle systems of exactly 2 equations");
  const vars = ctx.variables || {};
  const funcs = ctx.customFunctions;
  const parts = eqs.map((eq) => {
    const p = findEquationSign(eq);
    if (p < 0) throw new Error(`"${eq}" isn't an equation`);
    return [parseExpression(eq.slice(0, p)), parseExpression(eq.slice(p + 1))] as const;
  });
  const names = [
    ...new Set(eqs.flatMap((eq) => unknownsIn(eq.replace("=", " + "), vars, funcs))),
  ].sort();
  if (names.length !== 2)
    throw new Error(`A system of 2 equations needs exactly 2 unknowns (found ${names.join(", ") || "none"})`);
  const [u, v] = names;
  const coeffs = parts.map(([left, right]) => {
    const coefficients = linearCoefficients({type: "binary", op: "-", left, right}, names, (node) => {
      const value = evaluateAst(node, {variables: vars, customFunctions: funcs, budget: ctx.budget, evaluateAst, opsCount: 0, startTime: Date.now(), depth: 0});
      return typeof value === "number" ? value : null;
    });
    if (!coefficients) throw new Error("solve can only handle linear systems of equations");
    const scale = Math.max(...coefficients.map(Math.abs)) || 1;
    return {c: -coefficients[0] / scale, a: coefficients[1] / scale, b: coefficients[2] / scale};
  });
  const [e1, e2] = coeffs;
  const D = e1.a * e2.b - e2.a * e1.b;
  if (D === 0) throw new Error("The system has no unique solution");
  const x = cleanRoot((e1.c * e2.b - e2.c * e1.b) / D);
  const y = cleanRoot((e1.a * e2.c - e2.a * e1.c) / D);
  checkFinite([x, y]);
  return `${u} = ${x}, ${v} = ${y}`;
}


  return {solveForRoots, solveLinearSystem}
}
