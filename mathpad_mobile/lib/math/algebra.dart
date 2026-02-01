import 'dart:math' as math;

class Step {
  final String latex;
  final String description;
  Step(this.latex, this.description);
}

class AlgebraResult {
  final String result;
  final List<Step> steps;
  AlgebraResult(this.result, this.steps);
}

class Algebra {
  /// Simplifies simple algebraic expressions like "2x + 3x" -> "5.0x"
  static AlgebraResult simplify(String expr) {
    List<Step> steps = [];
    steps.add(Step(expr, "Original expression"));

    try {
      // 1. Identify variable (x, y, a, etc.)
      final match = RegExp(r'[a-zA-Z]').firstMatch(expr);
      if (match == null) return AlgebraResult(expr, steps);
      final v = match.group(0)!;

      // 2. Parse terms
      double coeff = 0;
      double constant = 0;

      final clean = expr.replaceAll(RegExp(r'\s+'), "");
      // matches: +2x, -3x, +5, -2, x, -x
      // Groups: 1=sign, 2=num, 3=var
      final regex = RegExp(r'([+\-]?)(\d*\.?\d*)([a-zA-Z]?)');

      final matches = regex.allMatches(clean);
      List<String> termsFound = [];

      for (final m in matches) {
        if (m.group(0)!.isEmpty) continue;

        final signStr = m.group(1) ?? "";
        final numPart = m.group(2) ?? "";
        final varPart = m.group(3) ?? "";

        final sign = signStr == "-" ? -1 : 1;
        double val = 1;
        if (numPart.isNotEmpty) val = double.parse(numPart);

        if (varPart == v) {
          coeff += sign * val;
          termsFound.add("${sign * val}$v");
        } else if (varPart.isEmpty && numPart.isNotEmpty) {
          constant += sign * val;
          termsFound.add("${sign * val}");
        }
      }

      if (termsFound.length > 1) {
        // Simple join for display
        final combined = termsFound.join(" + ").replaceAll("+ -", "- ");
        steps.add(Step(combined, "Identify like terms"));
      }

      String res = "";
      if (coeff != 0) res += "${coeff.toStringAsFixed(1)}$v";
      if (constant > 0) res += " + ${constant.toStringAsFixed(1)}";
      if (constant < 0) res += " - ${constant.abs().toStringAsFixed(1)}";

      if (res.startsWith(" + ")) res = res.substring(3);
      if (res.isEmpty) res = "0";

      steps.add(Step(res, "Combine coefficients"));
      return AlgebraResult(res, steps);
    } catch (e) {
      return AlgebraResult(expr, steps);
    }
  }

  /// Solves equation: ax^2 + bx + c = 0 or ax + b = c
  static AlgebraResult solve(dynamic eq) {
    // Overload support
    if (eq is List) {
      return solveSystem(eq.map((e) => e.toString()).toList());
    }
    String equation = eq.toString();

    List<Step> steps = [];
    steps.add(Step(equation, "Original equation"));

    try {
      final parts = equation.split("=");
      if (parts.length != 2) return AlgebraResult("Invalid equation", steps);

      final lhs = parts[0].trim();
      double rhsVal = 0;
      try {
        rhsVal = double.parse(parts[1].trim());
      } catch (_) {
        // If RHS isn't a number, maybe move it to LHS? For now allow only number RHS
        return AlgebraResult("RHS must be a number", steps);
      }

      // 3. Check for Trig/Log functions (Simple Inversion)
      final funcMatch = RegExp(
        r'^([a-z]+)\(([a-zA-Z])\)$',
      ).firstMatch(lhs.replaceAll(' ', ''));
      if (funcMatch != null) {
        final func = funcMatch.group(1)!;
        final variable = funcMatch.group(2)!;

        final inverses = {
          "sin": "asin",
          "cos": "acos",
          "tan": "atan",
          "asin": "sin",
          "acos": "cos",
          "atan": "tan",
          "log": "10^",
          "ln": "e^",
          "sqrt": "^2",
        };

        if (inverses.containsKey(func)) {
          final inv = inverses[func]!;
          steps.add(Step("$func($variable) = $rhsVal", "Identify function"));

          double resVal = 0;
          try {
            if (func == "sin")
              resVal = math.asin(rhsVal);
            else if (func == "cos")
              resVal = math.acos(rhsVal);
            else if (func == "tan")
              resVal = math.atan(rhsVal);
            else if (func == "log")
              resVal = math.pow(10, rhsVal).toDouble();
            else if (func == "ln")
              resVal = math.exp(rhsVal);
            else if (func == "sqrt")
              resVal = rhsVal * rhsVal;

            if (func == "sqrt" && rhsVal < 0)
              return AlgebraResult("No real solutions", steps);

            String stepLatex = "";
            if (inv == "10^")
              stepLatex = "$variable = 10^{$rhsVal}";
            else if (inv == "e^")
              stepLatex = "$variable = e^{$rhsVal}";
            else
              stepLatex = "$variable = $inv($rhsVal)";

            steps.add(Step(stepLatex, "Apply inverse $func"));
            return AlgebraResult(
              "$variable = ${resVal.toStringAsFixed(4)}",
              steps,
            );
          } catch (e) {
            return AlgebraResult("Error calculating inverse", steps);
          }
        }
      }

      // Parse terms
      final matchVar = RegExp(r'[a-zA-Z]').firstMatch(lhs);
      if (matchVar == null) return AlgebraResult("No variable found", steps);
      final v = matchVar.group(0)!;

      final cleanLhs = lhs.replaceAll(' ', '');
      // regex: 1=sign, 2=coeff, 3=var, 5=exponent
      final regex = RegExp(r'([+\-]?)(\d*\.?\d*)([a-zA-Z]?)(\^(\d+))?');
      final matches = regex.allMatches(cleanLhs);

      double a = 0; // x^2
      double b = 0; // x
      double c = 0; // const

      for (final m in matches) {
        if (m.group(0)!.isEmpty) continue;

        final sign = m.group(1) == "-" ? -1 : 1;
        double num = 1;
        if (m.group(2) != null && m.group(2)!.isNotEmpty) {
          num = double.parse(m.group(2)!);
        }

        final hasVar = m.group(3) == v;
        int exponent = 1;
        if (m.group(5) != null) exponent = int.parse(m.group(5)!);

        if (hasVar) {
          if (exponent == 2)
            a += sign * num;
          else if (exponent == 1)
            b += sign * num;
        } else if (m.group(2) != null && m.group(2)!.isNotEmpty) {
          c += sign * num;
        }
      }

      double cFinal = c - rhsVal;

      if (a == 0) {
        // Linear: bx + c = 0
        steps.add(Step("${b}$v + $cFinal = 0", "Linear equation identified"));
        if (b == 0) {
          return AlgebraResult(
            cFinal == 0 ? "Infinite solutions" : "No solution",
            steps,
          );
        }
        double res = -cFinal / b;
        steps.add(Step("$v = $res", "Subtract $cFinal and divide by $b"));
        return AlgebraResult("$v = $res", steps);
      } else {
        // Quadratic
        steps.add(
          Step("${a}$v^2 + ${b}$v + $cFinal = 0", "Standard Quadratic Form"),
        );
        steps.add(
          Step(
            "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
            "Apply Quadratic Formula",
          ),
        );

        double delta = b * b - 4 * a * cFinal;
        steps.add(
          Step(
            "\\Delta = ${b}^2 - 4(${a})(${cFinal}) = $delta",
            "Calculate Discriminant",
          ),
        );

        if (delta < 0) {
          return AlgebraResult("Complex roots", steps);
        }

        double sqrtDelta = math.sqrt(delta);
        double x1 = (-b + sqrtDelta) / (2 * a);
        double x2 = (-b - sqrtDelta) / (2 * a);

        steps.add(
          Step(
            "${v}_1 = \\frac{-$b + $sqrtDelta}{${2 * a}}",
            "Calculate root 1",
          ),
        );
        steps.add(
          Step(
            "${v}_2 = \\frac{-$b - $sqrtDelta}{${2 * a}}",
            "Calculate root 2",
          ),
        );

        return AlgebraResult("$v = [$x1, $x2]", steps);
      }
    } catch (e) {
      return AlgebraResult("Error: $e", steps);
    }
  }

  static AlgebraResult solveSystem(List<String> eqs) {
    List<Step> steps = [];
    if (eqs.length != 2)
      return AlgebraResult("Only 2 variables supported", steps);

    steps.add(
      Step(
        "\\begin{cases} ${eqs[0]} \\\\ ${eqs[1]} \\end{cases}",
        "System of Equations",
      ),
    );

    _LinearEq parse(String eq) {
      final parts = eq.split("=");
      final lhs = parts[0].replaceAll(' ', '');
      final rhs = double.parse(parts[1]);

      // Extract ax
      double a = 0;
      final mx = RegExp(r'([+\-]?)(\d*\.?\d*)x').firstMatch(lhs);
      if (mx != null) {
        double sign = mx.group(1) == "-" ? -1 : 1;
        String val = mx.group(2) ?? "";
        a = sign * (val.isEmpty ? 1 : double.parse(val));
      }

      // Extract by
      double b = 0;
      final my = RegExp(r'([+\-]?)(\d*\.?\d*)y').firstMatch(lhs);
      if (my != null) {
        double sign = my.group(1) == "-" ? -1 : 1;
        String val = my.group(2) ?? "";
        b = sign * (val.isEmpty ? 1 : double.parse(val));
      }
      return _LinearEq(a, b, rhs);
    }

    try {
      final eq1 = parse(eqs[0]);
      final eq2 = parse(eqs[1]);

      steps.add(
        Step("E1: ${eq1.a}x + ${eq1.b}y = ${eq1.rhs}", "Parsed Equation 1"),
      );
      steps.add(
        Step("E2: ${eq2.a}x + ${eq2.b}y = ${eq2.rhs}", "Parsed Equation 2"),
      );

      double D = eq1.a * eq2.b - eq2.a * eq1.b;
      steps.add(Step("D = ${D}", "Determinant"));

      if (D.abs() < 1e-9) return AlgebraResult("No unique solution", steps);

      double Dx = eq1.rhs * eq2.b - eq2.rhs * eq1.b;
      double Dy = eq1.a * eq2.rhs - eq2.a * eq1.rhs;

      double x = Dx / D;
      double y = Dy / D;

      steps.add(Step("x = $Dx / $D = $x", "Solve for x"));
      steps.add(Step("y = $Dy / $D = $y", "Solve for y"));

      return AlgebraResult("x = $x, y = $y", steps);
    } catch (e) {
      return AlgebraResult("Error parsing system", steps);
    }
  }
}

class _LinearEq {
  final double a;
  final double b;
  final double rhs;
  _LinearEq(this.a, this.b, this.rhs);
}
