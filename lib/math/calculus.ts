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
  // A corner or an endpoint such as sqrt(0) converges slowly on a uniform
  // grid. Refine only the intervals that contribute the largest error, then
  // verify against a second, independently partitioned adaptive estimate.
  const first = adaptiveIntegral(f, a, b, 0.3819660112501051);
  const second = adaptiveIntegral(f, a, b, 0.6180339887498949);
  if (first && second) {
    const scale = Math.max(first.magnitude, second.magnitude, Math.abs(first.value), Math.abs(second.value), Number.MIN_VALUE);
    if (Math.abs(first.value - second.value) <= 1e-10 * scale) return first.value;
  }
  throw new Error("integrate could not verify its accuracy — the function may oscillate too quickly or have a discontinuity");
}

interface Panel {
  from: number; to: number; first: number; middle: number; last: number;
  quarter: number; threeQuarter: number; value: number; error: number; magnitude: number;
}

/** Largest-error-first adaptive Simpson integration with bounded work. */
function adaptiveIntegral(f: RealFn, a: number, b: number, fraction: number): {value: number; magnitude: number} | null {
  const sample = (x: number) => finite(f(x), "integrate");
  const makePanel = (from: number, to: number, first: number, middle: number, last: number): Panel | null => {
    const half = from + (to - from) / 2;
    const q1 = from + (half - from) / 2, q3 = half + (to - half) / 2;
    if (q1 === from || q3 === to || half === from || half === to) return null;
    const quarter = sample(q1), threeQuarter = sample(q3), width = to - from;
    const whole = width / 6 * (first + 4 * middle + last);
    const left = width / 12 * (first + 4 * quarter + middle);
    const right = width / 12 * (middle + 4 * threeQuarter + last);
    const refined = left + right;
    const error = Math.abs(refined - whole) / 15;
    const value = finite(refined + (refined - whole) / 15, "integrate");
    const magnitude = finite(Math.abs(width) / 12 * (Math.abs(first) + 4*Math.abs(quarter) + 2*Math.abs(middle) + 4*Math.abs(threeQuarter) + Math.abs(last)), "integrate");
    return {from, to, first, middle, last, quarter, threeQuarter, value, error, magnitude};
  };
  const heap: Panel[] = [];
  const push = (panel: Panel) => {
    let i = heap.length;
    heap.push(panel);
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (heap[parent].error >= panel.error) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = panel;
  };
  const pop = (): Panel => {
    const result = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (2*i + 1 < heap.length) {
        let child = 2*i + 1;
        if (child + 1 < heap.length && heap[child + 1].error > heap[child].error) child++;
        if (heap[child].error <= last.error) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = last;
    }
    return result;
  };
  const split = a + (b - a) * fraction;
  const fa = sample(a), fs = sample(split), fb = sample(b);
  const first = makePanel(a, split, fa, sample(a + (split - a)/2), fs);
  const second = makePanel(split, b, fs, sample(split + (b - split)/2), fb);
  if (!first || !second) return null;
  push(first); push(second);
  let value = first.value + second.value, magnitude = first.magnitude + second.magnitude, error = first.error + second.error;
  while (heap.length < 4096) {
    const scale = Math.max(Math.abs(value), magnitude, Number.MIN_VALUE);
    // Require several subdivisions even for apparently exact coarse samples;
    // this reduces the chance that a periodic waveform aliases the probes.
    if (heap.length >= 16 && error <= 1e-12 * scale) return {value, magnitude};
    const current = pop(), middle = current.from + (current.to - current.from) / 2;
    const left = makePanel(current.from, middle, current.first, current.quarter, current.middle);
    const right = makePanel(middle, current.to, current.middle, current.threeQuarter, current.last);
    if (!left || !right) return null;
    value += left.value + right.value - current.value;
    magnitude += left.magnitude + right.magnitude - current.magnitude;
    error = Math.max(0, error + left.error + right.error - current.error);
    push(left); push(right);
  }
  return null;
}

