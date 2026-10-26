import type {Step, AlgebraResult} from "./types";

/** Linear terms in a single one-letter variable: 2x + 3x - 4, x, -x, 2*x. */
const LINEAR_TERM = String.raw`(?:\d+(?:\.\d*)?|\.\d+)?(?:\*?[a-zA-Z])?`;
const LINEAR_EXPR = new RegExp(String.raw`^[+-]?${LINEAR_TERM}(?:[+-]${LINEAR_TERM})*$`);
/** Polynomial terms up to x^2 in a single one-letter variable. */
const QUAD_TERM = String.raw`(?:\d+(?:\.\d*)?|\.\d+)?(?:\*?[a-zA-Z](?:\^[12])?)?`;
const QUAD_EXPR = new RegExp(String.raw`^[+-]?${QUAD_TERM}(?:[+-]${QUAD_TERM})*$`);

function singleVariable(s: string): boolean {
  return new Set(s.match(/[a-zA-Z]/g) ?? []).size <= 1;
}

export class LinearSimplifier {
  /** True when `simplify` can handle the expression exactly. */
  static canSimplify(expr: string): boolean {
    const clean = expr.replace(/\s+/g, "");
    if (!clean) return true;
    if (/[+-]{2}|[+-]$/.test(clean)) return false;
    return LINEAR_EXPR.test(clean) && singleVariable(clean);
  }

  /** True when `solve` can handle the equation exactly (ax^2 + bx + c = number). */
  static canSolve(eq: string): boolean {
    const parts = eq.split("=");
    if (parts.length !== 2) return false;
    const lhs = parts[0].replace(/\s+/g, "");
    const rhs = parts[1].trim();
    if (!lhs || !/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(rhs)) return false;
    if (/^([a-z]+)\(([a-zA-Z])\)$/.test(lhs)) return true;
    if (/[+-]{2}|[+-]$/.test(lhs)) return false;
    return QUAD_EXPR.test(lhs) && singleVariable(lhs);
  }

  /**
   * Simplifies simple algebraic expressions like "2x + 3x" -> "5.0x"
   */
  static simplify(expr: string): AlgebraResult {
    const steps: Step[] = [];
    steps.push({ latex: expr, description: "Original expression" });

    try {
      // Handle empty or whitespace-only input
      const trimmed = expr.trim();
      if (!trimmed) return { result: "", steps };

      // Anything beyond linear terms in one variable is returned unchanged
      // (never a wrong "simplification" such as x^2 + x → 2.0x + 2.0).
      if (!LinearSimplifier.canSimplify(trimmed)) return { result: expr, steps };

      // 1. Identify variable (x, y, a, etc.)
      const match = /[a-zA-Z]/.exec(trimmed);
      const v = match ? match[0] : null;

      // 2. Parse terms
      let coeff = 0;
      let constant = 0;

      const clean = trimmed.replace(/\s+/g, "").replace(/\*/g, "");
      // matches: +2x, -3x, +5, -2, x, -x
      const regex = /([+\-]?)(\d*\.?\d*)([a-zA-Z]?)/g;

      let m;
      let termsFound = [];

      while ((m = regex.exec(clean)) !== null) {
        if (m.index === regex.lastIndex) regex.lastIndex++;

        const full = m[0];
        if (!full) continue;

        const signStr = m[1];
        const numPart = m[2];
        const varPart = m[3];
        const sign = signStr === "-" ? -1 : 1;

        let val = 1;
        if (numPart !== "") val = parseFloat(numPart);

        if (varPart === v) {
          coeff += sign * val;
          termsFound.push(`${sign * val}${v}`);
        } else if (!varPart && numPart !== "") {
          constant += sign * val;
          termsFound.push(`${sign * val}`);
        }
      }

      if (termsFound.length > 1) {
        steps.push({
          latex: termsFound.join(" + ").replace(/\+\s-/g, "- "),
          description: "Identify like terms",
        });
      }

      const numberText = (n: number) => Number.isInteger(n) ? n.toFixed(1) : String(Number(n.toPrecision(15)));
      let res = "";
      if (coeff !== 0) res += `${numberText(coeff)}${v}`;
      if (constant > 0) res += ` + ${numberText(constant)}`;
      if (constant < 0) res += ` - ${numberText(Math.abs(constant))}`;

      if (res.startsWith(" + ")) res = res.substring(3);
      if (res === "") res = "0";

      steps.push({ latex: res, description: "Combine coefficients" });

      return { result: res, steps };
    } catch (e) {
      return { result: expr, steps };
    }
  }

}
