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
  let previousJump: number | undefined;
  let previousNoise = 0;
  let previousSideNoise = 0;
  let persistentJump = false;
  let previousExtrapolated: number | undefined;
  let previousExtrapolatedNoise = 0;
  let stableExtrapolated = 0;
  let stable = 0;
  for (let attempt = 0; attempt < 14; attempt++, h *= 0.37) {
    if (x + h === x || x - h === x) break;
    const plus = finite(f(x + h), "deriv"), minus = finite(f(x - h), "deriv");
    const d = (-finite(f(x + 2*h), "deriv") + 8*plus - 8*minus + finite(f(x - 2*h), "deriv")) / (12*h);
    const left = (center - minus) / h, right = (plus - center) / h;
    const jump = Math.abs(left - right);
    const noise = 32 * Number.EPSILON * Math.max(Math.abs(center), Math.abs(plus), Math.abs(minus)) / h;
    const sideNoise = noise / 8;
    const tolerance = Math.max(1e-7 * Math.max(Math.abs(d), Math.abs(previous ?? 0)), noise, Number.MIN_VALUE);
    // Agreement across unrelated step sizes and from both sides is required.
    // A smooth stationary point has shrinking one-sided differences; a corner
    // keeps the same jump at every scale, even when its amplitude is tiny.
    if (previousJump === undefined && jump > Math.max(sideNoise, 1e-4 * Math.max(Math.abs(left), Math.abs(right), Math.abs(d))))
      persistentJump = true;
    if (previousJump !== undefined && jump > sideNoise && previousJump > previousSideNoise)
      persistentJump = jump >= previousJump * 0.8;
    const sidesAgree = !persistentJump && (jump <= Math.max(noise, 1e-4 * Math.max(Math.abs(left), Math.abs(right), Math.abs(d))) ||
      previousJump !== undefined && jump < previousJump * 0.8);
    if (previous !== undefined && Math.abs(d - previous) <= tolerance && sidesAgree) stable++;
    else stable = 0;
    if (stable >= 2) return finite(d, "deriv");
    if (previous !== undefined) {
      // The five-point stencil has fourth-order truncation error. Compare
      // independently extrapolated values so a smooth zero derivative need
      // not be rejected just because the raw error shrinks toward zero.
      const decay = 0.37 ** 4;
      const extrapolated = (d - decay * previous) / (1 - decay);
      const extrapolatedNoise = Math.max(noise, previousNoise, 64 * Number.EPSILON * Math.max(Math.abs(d), Math.abs(previous)));
      const extrapolatedTolerance = Math.max(extrapolatedNoise, previousExtrapolatedNoise,
        1e-7 * Math.max(Math.abs(extrapolated), Math.abs(previousExtrapolated ?? 0)), Number.MIN_VALUE);
      if (previousExtrapolated !== undefined && sidesAgree && Math.abs(extrapolated - previousExtrapolated) <= extrapolatedTolerance) stableExtrapolated++;
      else stableExtrapolated = 0;
      if (stableExtrapolated >= 2) return Math.abs(extrapolated) <= extrapolatedNoise ? 0 : finite(extrapolated, "deriv");
      previousExtrapolated = extrapolated;
      previousExtrapolatedNoise = extrapolatedNoise;
    }
    previous = d;
    previousJump = jump;
    previousNoise = noise;
    previousSideNoise = sideNoise;
  }
  throw new Error("deriv could not verify a derivative here — the function may have a corner, discontinuity, or oscillate too quickly");
}

export function integral(f: RealFn, a: number, b: number): number {
  if (a === b) return 0;
  const simpson = (from: number, to: number, panels: number) => {
    const h = (to - from) / panels;
    const first = finite(f(from), "integrate"), last = finite(f(to), "integrate");
    let sum = first + last, magnitude = Math.abs(first) + Math.abs(last), correction = 0;
    for (let i = 1; i < panels; i++) {
      const weighted = (i % 2 ? 4 : 2) * finite(f(from + i*h), "integrate");
      magnitude += Math.abs(weighted);
      const value = weighted - correction;
      const next = sum + value;
      correction = (next - sum) - value;
      sum = next;
    }
    return {value: finite(h * sum / 3, "integrate"), magnitude: finite(Math.abs(h) * magnitude / 3, "integrate")};
  };
  let previous: ReturnType<typeof simpson> | undefined, stable = 0;
  // Unrelated grids avoid accepting the same aliased samples at every refinement.
  for (const panels of [32, 74, 162, 350, 754, 1618, 3478, 7466]) {
    const result = simpson(a, b, panels);
    const scale = Math.max(result.magnitude, previous?.magnitude ?? 0, Math.abs(result.value), Math.abs(previous?.value ?? 0), Number.MIN_VALUE);
    if (previous !== undefined && Math.abs(result.value - previous.value) <= 1e-10 * scale) stable++;
    else stable = 0;
    if (stable >= 2) {
      // A nonuniform split avoids accepting a waveform that aliases every
      // regular refinement grid. Both halves use the same Simpson accuracy.
      const split = a + (b - a) * 0.3819660112501051;
      const left = simpson(a, split, panels), right = simpson(split, b, panels);
      const independent = left.value + right.value;
      const verifyScale = Math.max(scale, left.magnitude + right.magnitude, Math.abs(independent));
      if (Math.abs(result.value - independent) <= 1e-10 * verifyScale) return result.value;
      stable = 0;
    }
    previous = result;
  }
  throw new Error("integrate could not verify its accuracy — the function may oscillate too quickly or have a discontinuity");
}

