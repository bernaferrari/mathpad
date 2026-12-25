"""Regenerate real-root fixtures with uv run scripts/reference-roots.py."""
# /// script
# dependencies = ["sympy==1.14.0"]
# ///

import json
import subprocess
from pathlib import Path

from sympy import Abs, Poly, Rational, S, solveset, sqrt, symbols

x = symbols("x", real=True)
cases = {}
for expr in [x**-2, x**-3, x**-4, (sqrt(x) - 1)**2, Abs(x**2 - 1), (x**2 - 1)**2]:
    for rhs in [1, 2, 4, 9]:
        roots = solveset(expr - rhs, x, domain=S.Reals)
        # Keep the translation symbolic in MathPad so the test exercises
        # rearrangement. The reference solution is computed at a = 0.
        source = str(expr).replace("**", "^").replace("Abs", "abs").replace("x", "(x-a)")
        cases[f"{source} = {rhs}"] = sorted(map(float, roots))

target = Path(__file__).resolve().parents[1] / "test/engine/golden/reference-roots.json"
target.write_text(json.dumps(cases, indent=2) + "\n")
subprocess.run(["pnpm", "exec", "oxfmt", "--write", str(target)], check=True, cwd=target.parents[3])

# Exact, independent real-root counts. Include clustered and repeated zeros
# as well as irreducible factors with no real zeros.

polynomials = {}
for degree in range(3, 13):
    for expr in (x**degree - x - 1, (x - 2)**(degree - 2) * (x**2 - 2)):
        roots = Poly(expr, x).real_roots(multiple=False)
        polynomials[str(expr).replace("**", "^")] = [float(root) for root, _ in roots]
for expr in (
    (x-1)*(x-1-Rational(1,10**9))*(x-1-Rational(2,10**9)),
    (3*x-1)**4*(x+2)**2*(x**2+7),
    x**6 + x**2 + 1, x**5 - 10**45,
):
    roots = Poly(expr, x).real_roots(multiple=False)
    polynomials[str(expr).replace("**", "^")] = [float(root) for root, _ in roots]
target = target.with_name("polynomial-roots.json")
target.write_text(json.dumps(polynomials, indent=2) + "\n")
subprocess.run(["pnpm", "exec", "oxfmt", "--write", str(target)], check=True, cwd=target.parents[3])
