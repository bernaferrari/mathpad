type RealFn = (x: number) => number;

function finite(n: number, where: string): number {
  if (!Number.isFinite(n))
    throw new Error(`${where}: the function isn't defined (or blows up) in that range`);
  return n;
}

export function derivative(f: RealFn, x: number): number {
  const center = finite(f(x), "deriv");
  let h = 1e-3 * Math.max(1, Math.abs(x));
  let previous: number | undefined;
  let stable = 0;
  for (let attempt = 0; attempt < 14; attempt++, h *= 0.37) {
    if (x + h === x || x - h === x) break;
    const plus = finite(f(x + h), "deriv"), minus = finite(f(x - h), "deriv");
    const d = (-finite(f(x + 2*h), "deriv") + 8*plus - 8*minus + finite(f(x - 2*h), "deriv")) / (12*h);
    const scale = Math.max(1, Math.abs(d));
    const left = (center - minus) / h, right = (plus - center) / h;
    // Agreement across unrelated step sizes and from both sides is required.
    if (previous !== undefined && Math.abs(d - previous) < 1e-7 * scale && Math.abs(left - right) < 1e-4 * scale) stable++;
    else stable = 0;
    if (stable >= 2) return finite(d, "deriv");
    previous = d;
  }
  throw new Error("deriv could not verify a derivative here — the function may have a corner, discontinuity, or oscillate too quickly");
}

export function integral(f: RealFn, a: number, b: number): number {
  if (a === b) return 0;
  const simpson = (panels: number) => {
    const h = (b - a) / panels;
    let sum = finite(f(a), "integrate") + finite(f(b), "integrate"), correction = 0;
    for (let i = 1; i < panels; i++) {
      const value = (i % 2 ? 4 : 2) * finite(f(a + i*h), "integrate") - correction;
      const next = sum + value;
      correction = (next - sum) - value;
      sum = next;
    }
    return finite(h * sum / 3, "integrate");
  };
  let previous: number | undefined, stable = 0;
  // Unrelated grids avoid accepting the same aliased samples at every refinement.
  for (const panels of [32, 74, 162, 350, 754, 1618, 3478, 7466]) {
    const result = simpson(panels);
    if (previous !== undefined && Math.abs(result - previous) <= 1e-10 * Math.max(1, Math.abs(result))) stable++;
    else stable = 0;
    if (stable >= 2) return result;
    previous = result;
  }
  throw new Error("integrate could not verify its accuracy — the function may oscillate too quickly or have a discontinuity");
}

