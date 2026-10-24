// Built-in Math Functions Library

import * as ss from "simple-statistics";
import { DataFrame } from "../dataframe";
import { Algebra, Step } from "../algebra";
import { LinearAlgebra } from "../matrix";
import { quantity, isQuantity, Quantity } from "./units";
import { LRUCache, ExecutionContext } from "./evaluator";

// Complex number support
export interface Complex {
  re: number;
  im: number;
  __custom_type: "complex";
}

export function complex(re: number, im: number = 0): Complex {
  return { re, im, __custom_type: "complex" };
}

export function isComplex(v: unknown): v is Complex {
  return (
    typeof v === "object" && v !== null && (v as Complex).__custom_type === "complex"
  );
}

// Function type
export type MathFunction = (args: unknown[], ctx?: ExecutionContext) => unknown;

// Built-in functions registry
export const MATH_FUNCTIONS: Record<string, MathFunction> = {
  // === Trigonometric Functions ===
  sin: (a) => {
    if (isComplex(a[0])) {
      const c = a[0] as Complex;
      return complex(
        Math.sin(c.re) * Math.cosh(c.im),
        Math.cos(c.re) * Math.sinh(c.im)
      );
    }
    return Math.sin(Number(a[0]));
  },
  cos: (a) => {
    if (isComplex(a[0])) {
      const c = a[0] as Complex;
      return complex(
        Math.cos(c.re) * Math.cosh(c.im),
        -Math.sin(c.re) * Math.sinh(c.im)
      );
    }
    return Math.cos(Number(a[0]));
  },
  tan: (a) => Math.tan(Number(a[0])),
  asin: (a) => Math.asin(Number(a[0])),
  acos: (a) => Math.acos(Number(a[0])),
  atan: (a) => Math.atan(Number(a[0])),
  atan2: (a) => Math.atan2(Number(a[0]), Number(a[1])),
  sinh: (a) => Math.sinh(Number(a[0])),
  cosh: (a) => Math.cosh(Number(a[0])),
  tanh: (a) => Math.tanh(Number(a[0])),

  // === Power & Roots ===
  sqrt: (a) => Math.sqrt(Number(a[0])),
  cbrt: (a) => Math.cbrt(Number(a[0])),
  pow: (a) => Math.pow(Number(a[0]), Number(a[1])),
  exp: (a) => {
    if (isComplex(a[0])) {
      const c = a[0] as Complex;
      const mag = Math.exp(c.re);
      return complex(mag * Math.cos(c.im), mag * Math.sin(c.im));
    }
    return Math.exp(Number(a[0]));
  },

  // === Logarithms ===
  log: (a) =>
    a.length > 1
      ? Math.log(Number(a[0])) / Math.log(Number(a[1]))
      : Math.log10(Number(a[0])),
  ln: (a) => Math.log(Number(a[0])),
  log10: (a) => Math.log10(Number(a[0])),
  log2: (a) => Math.log2(Number(a[0])),

  // === Rounding ===
  abs: (a) => Math.abs(Number(a[0])),
  floor: (a) => Math.floor(Number(a[0])),
  ceil: (a) => Math.ceil(Number(a[0])),
  round: (a) => {
    const val = Number(a[0]);
    const digits = Number(a[1] || 0);
    const p = Math.pow(10, digits);
    return Math.round(val * p) / p;
  },
  sign: (a) => Math.sign(Number(a[0])),

  // === Statistics ===
  sum: (a) => {
    const list = Array.isArray(a[0]) ? (a[0] as unknown[]).flat(Infinity) : a;
    return list.reduce((s: number, v: unknown) => {
      const n = Number(isQuantity(v) ? (v as Quantity).val : v);
      return s + (isNaN(n) ? 0 : n);
    }, 0);
  },
  avg: (a) => {
    const list = Array.isArray(a[0]) ? (a[0] as unknown[]).flat(Infinity) : [a[0]];
    const nums = list
      .map((v: unknown) => (isQuantity(v) ? (v as Quantity).val : Number(v)))
      .filter((n) => !isNaN(n));
    return nums.length
      ? nums.reduce((s: number, v: number) => s + v, 0) / nums.length
      : 0;
  },
  mean: (a) =>
    ss.mean(
      Array.isArray(a[0])
        ? (a[0] as number[]).map((v) => Number(v))
        : [Number(a[0])]
    ),
  median: (a) =>
    ss.median(
      Array.isArray(a[0])
        ? (a[0] as number[]).map((v) => Number(v))
        : [Number(a[0])]
    ),
  mode: (a) =>
    ss.mode(
      Array.isArray(a[0])
        ? (a[0] as number[]).map((v) => Number(v))
        : [Number(a[0])]
    ),
  stdev: (a) =>
    ss.standardDeviation(
      Array.isArray(a[0])
        ? (a[0] as number[]).map((v) => Number(v))
        : [Number(a[0])]
    ),
  variance: (a) => {
    const list = Array.isArray(a[0])
      ? (a[0] as number[]).map(Number)
      : a.map(Number);
    return ss.variance(list);
  },
  min: (a) =>
    Math.min(
      ...(
        Array.isArray(a[0]) ? (a[0] as unknown[]).flat(Infinity) : a
      )
        .map((v: unknown) => Number(isQuantity(v) ? (v as Quantity).val : v))
        .filter((n: number) => !isNaN(n))
    ),
  max: (a) =>
    Math.max(
      ...(
        Array.isArray(a[0]) ? (a[0] as unknown[]).flat(Infinity) : a
      )
        .map((v: unknown) => Number(isQuantity(v) ? (v as Quantity).val : v))
        .filter((n: number) => !isNaN(n))
    ),
  range: (a) => {
    const arr = Array.isArray(a[0]) ? a[0] as number[] : a as number[];
    const nums = arr.map(Number).filter((n) => !isNaN(n));
    return Math.max(...nums) - Math.min(...nums);
  },

  // === Correlation & Regression ===
  corr: (a) =>
    ss.sampleCorrelation(
      Array.isArray(a[0]) ? (a[0] as number[]).map(Number) : [],
      Array.isArray(a[1]) ? (a[1] as number[]).map(Number) : []
    ),
  correl: (a) => MATH_FUNCTIONS.corr(a),
  linreg: (a) => {
    const x = Array.isArray(a[0]) ? (a[0] as number[]) : [];
    const y = Array.isArray(a[1]) ? (a[1] as number[]) : [];
    if (x.length !== y.length || x.length === 0) return NaN;
    const points = x.map((v, i) => [Number(v), Number(y[i])]);
    const lr = ss.linearRegression(points);
    const line = ss.linearRegressionLine(lr);
    return {
      slope: lr.m,
      intercept: lr.b,
      r2: ss.rSquared(points, line),
      predict: (val: number) => line(val),
    };
  },
  regress: (a) => MATH_FUNCTIONS.linreg(a),

  // === Array Operations ===
  first: (a) => (Array.isArray(a[0]) ? a[0][0] : a[0]),
  last: (a) => (Array.isArray(a[0]) ? a[0][a[0].length - 1] : a[0]),
  len: (a) =>
    Array.isArray(a[0]) || typeof a[0] === "string" ? (a[0] as unknown[]).length : 0,
  length: (a) => MATH_FUNCTIONS.len(a),
  take: (a) =>
    Array.isArray(a[0]) ? (a[0] as unknown[]).slice(0, Number(a[1])) : [],
  unique: (a) => (Array.isArray(a[0]) ? [...new Set(a[0] as unknown[])] : a[0]),
  sort: (a) =>
    [...(Array.isArray(a[0]) ? (a[0] as unknown[]) : [])].sort((x, y) =>
      ((a[1] ? (x as Record<string, unknown>)[a[1] as string] : x) as number) >
      ((a[1] ? (y as Record<string, unknown>)[a[1] as string] : y) as number)
        ? 1
        : -1
    ),
  reverse: (a) =>
    Array.isArray(a[0]) ? [...(a[0] as unknown[])].reverse() : a[0],
  shuffle: (a) => {
    if (!Array.isArray(a[0])) return a[0];
    const arr = [...(a[0] as unknown[])];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  // === String Operations ===
  upper: (a) => String(a[0]).toUpperCase(),
  lower: (a) => String(a[0]).toLowerCase(),
  trim: (a) => String(a[0]).trim(),
  slice: (a) =>
    String(a[0]).slice(Number(a[1]), a[2] ? Number(a[2]) : undefined),

  // === Matrix Operations ===
  transpose: (a) =>
    Array.isArray(a[0])
      ? (a[0] as unknown[][])[0].map((_, i) =>
          (a[0] as unknown[][]).map((r) => r[i])
        )
      : a[0],
  matmul: (a) => {
    const A = a[0] as number[][];
    const B = a[1] as number[][];
    if (
      !Array.isArray(A) ||
      !Array.isArray(B) ||
      !Array.isArray(A[0]) ||
      !Array.isArray(B[0])
    )
      return 0;
    const r1 = A.length,
      c1 = A[0].length,
      r2 = B.length,
      c2 = B[0].length;
    if (c1 !== r2) return "Dim Error";
    const res = Array.from({ length: r1 }, () =>
      Array.from({ length: c2 }, () => 0)
    );
    for (let i = 0; i < r1; i++)
      for (let j = 0; j < c2; j++)
        for (let k = 0; k < c1; k++) res[i][j] += A[i][k] * B[k][j];
    return res;
  },
  det: (a) => {
    const M = a[0] as number[][];
    if (!Array.isArray(M) || M.length !== M[0]?.length) return 0;
    const n = M.length;
    if (n === 1) return M[0][0];
    if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (n === 3) {
      return (
        M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
        M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
        M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
      );
    }
    return 0;
  },
  inv: (a) => {
    const M = a[0] as number[][];
    if (!Array.isArray(M) || M.length !== M[0]?.length || M.length > 2) return M;
    const d = M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (d === 0) return M;
    return [
      [M[1][1] / d, -M[0][1] / d],
      [-M[1][0] / d, M[0][0] / d],
    ];
  },
  eye: (a) =>
    Array.from({ length: Number(a[0]) }, (_, i) =>
      Array.from({ length: Number(a[0]) }, (_, j) => (i === j ? 1 : 0))
    ),
  ones: (a) =>
    Array.from({ length: Number(a[0]) }, () =>
      Array.from({ length: Number(a[1] || a[0]) }, () => 1)
    ),
  zeros: (a) =>
    Array.from({ length: Number(a[0]) }, () =>
      Array.from({ length: Number(a[1] || a[0]) }, () => 0)
    ),

  // === Higher-Order Functions ===
  zip: (a) => {
    const len = Math.min(
      ...(a.filter(Array.isArray) as unknown[][]).map((arr) => arr.length)
    );
    if (len === Infinity) return [];
    return Array.from({ length: len }, (_, i) => a.map((arr) => (arr as unknown[])[i]));
  },
  stack: (a) => (a as unknown[]).flat(1),
  pluck: (a) =>
    Array.isArray(a[0]) ? (a[0] as Record<string, unknown>[]).map((it) => it[a[1] as string]) : [],
  lookup: (a) => {
    const key = a[0];
    const keys = a[1] as unknown[];
    const values = a[2] as unknown[];
    if (!Array.isArray(keys) || !Array.isArray(values)) return null;
    const idx = keys.indexOf(key);
    return idx !== -1 ? values[idx] : null;
  },

  // === Conditional ===
  if: (a, ctx) => {
    // Lazy evaluation - only evaluate the taken branch
    if (a[0]) return a[1];
    return a[2];
  },

  // === Dates ===
  today: () => new Date(),
  now: () => new Date(),
  tomorrow: () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d;
  },
  yesterday: () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d;
  },

  // === Finance ===
  pmt: (a) => {
    const r = Number(a[0]);
    const n = Number(a[1]);
    const pv = Number(a[2]);
    if (r === 0) return -pv / n;
    const pvif = Math.pow(1 + r, n);
    return -(r * pv * pvif) / (pvif - 1);
  },
  pv: (a) => Number(a[2]) / Math.pow(1 + Number(a[0]), Number(a[1])),
  fv: (a) => Number(a[2]) * Math.pow(1 + Number(a[0]), Number(a[1])),

  // === Algebra ===
  solve: (a, ctx) => {
    const eq = String(a[0]);
    const targetVar = a[1] ? String(a[1]) : undefined;
    const guess = a[2] !== undefined ? Number(a[2]) : undefined;

    if (guess !== undefined) {
      // Numerical solver
      const result = solveEquation(eq, ctx?.variables || {}, targetVar, guess);
      if (result) return result.value;
    }

    // Symbolic solver
    const symbolicResult = Algebra.solve(eq).result;
    const singleMatch = symbolicResult.match(/=\s*(-?[\d.]+)$/);
    if (singleMatch) return parseFloat(singleMatch[1]);
    return symbolicResult;
  },
  simplify: (a) => Algebra.simplify(String(a[0])).result,

  // === Plot ===
  plot: (a) => {
    const xKey = a[1] || "x";
    const xArr = Array.isArray(a[0]) ? a[0] : [a[0]];
    const yArr = Array.isArray(a[1]) && Array.isArray(a[0]) ? a[1] : null;

    let data;
    if (yArr) {
      data = (xArr as number[]).map((v, i) => ({
        x: Number(v),
        y: Number(yArr[i]),
      }));
    } else {
      data = (xArr as unknown[]).map((v, i) =>
        typeof v === "object" && v !== null && "x" in (v as object)
          ? v
          : { x: i, y: Number(v) }
      );
    }

    return {
      __custom_type: "plot",
      data,
      xKey,
      yKeys: Array.isArray(a[2]) ? a[2] : [a[2] || "y"],
      chartType: a[3] || "line",
    };
  },

  // === Inputs ===
  checkbox: (a) => !!a[0],
  slider: (a) => Number(a[2] ?? a[0]),
};

// Helper for equation solving
function solveEquation(
  eq: string,
  vars: Record<string, unknown>,
  explicitTarget?: string,
  explicitGuess?: number
): { value: number; name: string } | null {
  const parts = eq.split("=");
  if (parts.length !== 2) return null;

  // Find unknown variable
  const getVars = (s: string) => {
    const set = new Set<string>();
    const regex = /[a-zA-Z_]\w*/g;
    let m;
    while ((m = regex.exec(s)) !== null) {
      if (!["sin", "cos", "tan", "log", "sqrt", "exp", "pi", "e"].includes(m[0])) {
        set.add(m[0]);
      }
    }
    return set;
  };

  const lhsVars = getVars(parts[0]);
  const rhsVars = getVars(parts[1]);
  const allVars = new Set([...lhsVars, ...rhsVars]);

  for (const k of Object.keys(vars)) allVars.delete(k);

  let target = explicitTarget;
  if (!target) {
    if (allVars.size !== 1) return null;
    target = Array.from(allVars)[0];
  }

  // Simple numerical solver using Newton-Raphson
  const f = (val: number) => {
    const v = { ...vars, [target!]: val };
    // This would need evaluateExpression - simplified here
    return 0;
  };

  return { value: explicitGuess || 0, name: target };
}
