export interface Step {
  latex: string;
  description: string;
}

export interface AlgebraResult {
  result: string;
  steps: Step[];
}

/** Linear terms in a single one-letter variable: 2x + 3x - 4, x, -x, 2*x. */
const LINEAR_TERM = String.raw`(?:\d+(?:\.\d*)?|\.\d+)?(?:\*?[a-zA-Z])?`;
const LINEAR_EXPR = new RegExp(String.raw`^[+-]?${LINEAR_TERM}(?:[+-]${LINEAR_TERM})*$`);
/** Polynomial terms up to x^2 in a single one-letter variable. */
const QUAD_TERM = String.raw`(?:\d+(?:\.\d*)?|\.\d+)?(?:\*?[a-zA-Z](?:\^[12])?)?`;
const QUAD_EXPR = new RegExp(String.raw`^[+-]?${QUAD_TERM}(?:[+-]${QUAD_TERM})*$`);

function singleVariable(s: string): boolean {
  return new Set(s.match(/[a-zA-Z]/g) ?? []).size <= 1;
}

export class Algebra {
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
      if (!Algebra.canSimplify(trimmed)) return { result: expr, steps };

      // 1. Identify variable (x, y, a, etc.)
      const match = /[a-zA-Z]/.exec(trimmed);
      const v = match ? match[0] : null;

      // 2. Parse terms
      let coeff = 0;
      let constant = 0;

      const clean = trimmed.replace(/\s+/g, "");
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

      let res = "";
      if (coeff !== 0) res += `${coeff.toFixed(1)}${v}`;
      if (constant > 0) res += ` + ${constant.toFixed(1)}`;
      if (constant < 0) res += ` - ${Math.abs(constant).toFixed(1)}`;

      if (res.startsWith(" + ")) res = res.substring(3);
      if (res === "") res = "0";

      steps.push({ latex: res, description: "Combine coefficients" });

      return { result: res, steps };
    } catch (e) {
      return { result: expr, steps };
    }
  }

  /**
   * Solves equation: ax^2 + bx + c = 0 or ax + b = c
   */
  static solve(eq: string | string[]): AlgebraResult {
    // Overload: Check if array
    if (Array.isArray(eq)) {
      return Algebra.solveSystem(eq);
    }

    const steps: Step[] = [];
    steps.push({ latex: eq, description: "Original equation" });

    try {
      const parts = eq.split("=");
      if (parts.length !== 2) return { result: "Invalid equation", steps };
      if (!Algebra.canSolve(eq)) return { result: "Unsupported equation", steps };

      const lhs = parts[0].trim();
      const rhsVal = parseFloat(parts[1].trim());

      // 3. Check for Trig/Log functions (Simple Inversion)
      // sin(x) = 0.5 -> x = asin(0.5)
      // log(x) = 2 -> x = 10^2
      // ln(x) = 2 -> x = e^2
      const funcMatch = /^([a-z]+)\(([a-zA-Z])\)$/.exec(
        lhs.replace(/\s+/g, ""),
      );
      if (funcMatch) {
        const func = funcMatch[1];
        const variable = funcMatch[2];

        const inverses: Record<string, string> = {
          sin: "asin",
          cos: "acos",
          tan: "atan",
          asin: "sin",
          acos: "cos",
          atan: "tan",
          log: "10^",
          ln: "e^",
          sqrt: "^2",
        };

        if (inverses[func]) {
          const inv = inverses[func];
          steps.push({
            latex: `${func}(${variable}) = ${rhsVal}`,
            description: "Identify function",
          });

          let res = "";
          let resVal = 0;

          // Calculate value if possible
          try {
            if (func === "sin") resVal = Math.asin(rhsVal);
            else if (func === "cos") resVal = Math.acos(rhsVal);
            else if (func === "tan") resVal = Math.atan(rhsVal);
            else if (func === "log") resVal = Math.pow(10, rhsVal);
            else if (func === "ln") resVal = Math.exp(rhsVal);
            else if (func === "sqrt") resVal = rhsVal * rhsVal;

            if (func === "sqrt" && rhsVal < 0)
              return { result: "No real solutions", steps }; // sqrt(x) = -1 impossible real

            // Format
            // If it's 10^ or e^, we might want to show that
            if (inv === "10^")
              steps.push({
                latex: `${variable} = 10^{${rhsVal}}`,
                description: "Apply inverse log",
              });
            else if (inv === "e^")
              steps.push({
                latex: `${variable} = e^{${rhsVal}}`,
                description: "Apply inverse ln",
              });
            else
              steps.push({
                latex: `${variable} = ${inv}(${rhsVal})`,
                description: `Apply inverse ${func}`,
              });

            return { result: `${variable} = ${resVal.toFixed(4)}`, steps };
          } catch (e) {
            return { result: "Error calculating inverse", steps };
          }
        }
      }

      // Parse LHS for ax^2 + bx + c
      // We need to find the variable name first
      const varMatch = /[a-zA-Z]/.exec(lhs);
      if (!varMatch) return { result: "No variable found", steps };
      const v = varMatch[0];

      // Parse terms: ax^2, bx, c
      const cleanLhs = lhs.replace(/\s+/g, "");
      // Regex groups:
      // 1: sign (+/-)
      // 2: coeff (digits)
      // 3: variable
      // 4: exponent (^2)
      const regex = /([+\-]?)(\d*\.?\d*)([a-zA-Z]?)(\^(\d+))?/g;

      let a = 0; // x^2
      let b = 0; // x
      let c = 0; // constant

      let m;
      while ((m = regex.exec(cleanLhs)) !== null) {
        if (m.index === regex.lastIndex) regex.lastIndex++;
        const full = m[0];
        if (!full) continue;

        const sign = m[1] === "-" ? -1 : 1;

        let num = 1;
        if (m[2] !== "") num = parseFloat(m[2]);

        const hasVar = m[3] === v;
        const exponent = m[5] ? parseInt(m[5]) : 1;

        if (hasVar) {
          if (exponent === 2) a += sign * num;
          else if (exponent === 1) b += sign * num;
        } else if (m[2] !== "") {
          // Constant
          c += sign * num;
        }
      }

      // Equation: ax^2 + bx + c = rhs
      const c_final = c - rhsVal; // Move rhs to lhs

      // Check if Linear or Quadratic
      if (a === 0) {
        // Linear: bx + c_final = 0
        steps.push({
          latex: `${b}${v} + ${c_final} = 0`,
          description: "Linear equation identified",
        });
        if (b === 0) {
          return {
            result: c_final === 0 ? "Infinite solutions" : "No solution",
            steps,
          };
        }
        const res = -c_final / b;
        // Format description nicely
        const constDesc = c_final < 0
          ? `Add ${Math.abs(c_final)}`
          : `Subtract ${c_final}`;
        steps.push({
          latex: `${v} = ${res}`,
          description: `${constDesc} and divide by ${b}`,
        });
        return { result: `${v} = ${res}`, steps };
      }

      // Quadratic: ax^2 + bx + c_final = 0
      steps.push({
        latex: `${a}${v}^2 + ${b}${v} + ${c_final} = 0`,
        description: "Standard Quadratic Form",
      });

      // Quadratic Formula: (-b +/- sqrt(b^2 - 4ac)) / 2a
      steps.push({
        latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
        description: "Apply Quadratic Formula",
      });

      const delta = b * b - 4 * a * c_final;
      steps.push({
        latex: `\\Delta = ${b}^2 - 4(${a})(${c_final}) = ${delta}`,
        description: "Calculate Discriminant",
      });

      if (delta < 0) {
        // Complex roots: (-b +/- i*sqrt(|delta|)) / 2a
        const realPart = -b / (2 * a);
        const imagPart = Math.abs(Math.sqrt(Math.abs(delta)) / (2 * a));

        const formatComplex = (r: number, i: number, sign: "+" | "-") => {
          const iStr = i === 1 ? "i" : `${i.toFixed(2)}i`;
          if (Math.abs(r) < 1e-10) return sign === "-" ? `-${iStr}` : iStr;
          return `${r.toFixed(2)} ${sign} ${iStr}`;
        };

        const x1 = formatComplex(realPart, imagPart, "+");
        // For second root, we subtract the imaginary part
        const x2 = formatComplex(realPart, imagPart, "-");

        steps.push({
          latex: `x = ${realPart.toFixed(2)} \\pm ${imagPart.toFixed(2)}i`,
          description: "Complex Roots found",
        });

        return { result: `${v} = [${x1}, ${x2}]`, steps };
      }

      const sqrtDelta = Math.sqrt(delta);
      const x1 = (-b + sqrtDelta) / (2 * a);
      const x2 = (-b - sqrtDelta) / (2 * a);

      steps.push({
        latex: `${v}_1 = \\frac{${-b} + ${sqrtDelta.toFixed(2)}}{${2 * a}}`,
        description: "Calculate root 1",
      });

      steps.push({
        latex: `${v}_2 = \\frac{${-b} - ${sqrtDelta.toFixed(2)}}{${2 * a}}`,
        description: "Calculate root 2",
      });

      if (delta === 0) {
        return { result: `${v} = [${x1}]`, steps };
      }

      // Return array format
      return { result: `${v} = [${x1}, ${x2}]`, steps };
    } catch (e) {
      return { result: "Error", steps };
    }
  }

  /**
   * Solves a system of 2 linear equations
   * solve(["x + y = 10", "x - y = 4"])
   */
  static solveSystem(eqs: string[]): AlgebraResult {
    const steps: Step[] = [];
    if (eqs.length !== 2)
      return { result: "Only systems of 2 equations supported", steps };

    steps.push({
      latex: "\\begin{cases} " + eqs[0] + " \\\\ " + eqs[1] + " \\end{cases}",
      description: "System of Equations",
    });

    // 1. Isolate variable in Eq1
    const parseLinear2Var = (eq: string) => {
      const parts = eq.split("=");
      const lhs = parts[0].replace(/\s+/g, "");
      const rhs = parseFloat(parts[1]);

      let a = 0,
        b = 0; // ax + by = rhs

      // extract ax
      const mx = /([+\-]?)(\d*\.?\d*)x/.exec(lhs);
      if (mx) {
        const sign = mx[1] === "-" ? -1 : 1;
        const valStr = mx[2];
        const val =
          valStr === "" || valStr === undefined ? 1 : parseFloat(valStr);
        a = sign * val;
      } else {
        // check if x is there without any specific capture group?
        // no, regex above works for 'x' -> m[1]='', m[2]=''
      }

      // extract by
      const my = /([+\-]?)(\d*\.?\d*)y/.exec(lhs);
      if (my) {
        const sign = my[1] === "-" ? -1 : 1;
        const valStr = my[2];
        const val =
          valStr === "" || valStr === undefined ? 1 : parseFloat(valStr);
        b = sign * val;
      }

      // extract constant on LHS? Ignoring for now assuming ax+by=c format
      return { a, b, rhs };
    };

    const eq1 = parseLinear2Var(eqs[0]);
    const eq2 = parseLinear2Var(eqs[1]);

    if (eq1.a === 0 && eq1.b === 0) return { result: "Invalid Eq 1", steps };
    if (eq2.a === 0 && eq2.b === 0) return { result: "Invalid Eq 2", steps };

    steps.push({
      latex: `E1: ${eq1.a}x + ${eq1.b}y = ${eq1.rhs}`,
      description: "Parsed Equation 1",
    });
    steps.push({
      latex: `E2: ${eq2.a}x + ${eq2.b}y = ${eq2.rhs}`,
      description: "Parsed Equation 2",
    });

    // Determinant Method (Cramer's Rule)
    const D = eq1.a * eq2.b - eq2.a * eq1.b;
    steps.push({
      latex: `D = (${eq1.a})(${eq2.b}) - (${eq2.a})(${eq1.b}) = ${D}`,
      description: "Calculate Determinant",
    });

    if (Math.abs(D) < 1e-9) {
      return { result: "No unique solution", steps };
    }

    const Dx = eq1.rhs * eq2.b - eq2.rhs * eq1.b;
    const Dy = eq1.a * eq2.rhs - eq2.a * eq1.rhs;

    const x = Dx / D;
    const y = Dy / D;

    steps.push({
      latex: `x = \\frac{D_x}{D} = \\frac{${Dx}}{${D}} = ${x}`,
      description: "Solve for x",
    });
    steps.push({
      latex: `y = \\frac{D_y}{D} = \\frac{${Dy}}{${D}} = ${y}`,
      description: "Solve for y",
    });

    return { result: `x = ${x}, y = ${y}`, steps };
  }
}
