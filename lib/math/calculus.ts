type RealFn = (x: number) => number

function finite(n: number, where: string): number {
  if (!Number.isFinite(n)) throw new Error(`${where}: the function isn't defined (or blows up) in that range`)
  return n
}

/**
 * Keep only the digits a numeric method verified. Both methods accept a
 * result once independent estimates agree to ~1e-10, so the trailing digits
 * of 2.9999999999982765 are noise, not information: it reads as 3.
 */
function settle(value: number, digits: number): number {
  if (value === 0 || !Number.isFinite(value)) return value
  const rounded = Number(value.toPrecision(digits))
  return Number.isFinite(rounded) ? rounded : value
}

export function derivative(f: RealFn, x: number): number {
  const center = finite(f(x), "deriv")
  const initialH = 1e-3 * Math.max(1, Math.abs(x))
  let h = initialH
  let monotoneChange = false
  let observedVariation = false
  // A huge vertical offset (e.g. 1e18 + x) can quantize every probe so that
  // f(x + h) === f(x) even though the true slope is O(1). For ordinary constant
  // functions (5, pi, floor(x) at 1.5, sin(2x) - 2*sin(x)*cos(x)), the ULP at
  // center is far smaller than the initial step, so zero variation means slope 0.
  const quantizedOffset = center !== 0 && Math.abs(center) * Number.EPSILON >= 1e-6 * initialH
  const finish = (value: number, noise: number): number => {
    if (center !== 0 && ((!observedVariation && quantizedOffset) || (monotoneChange && noise > 1e-7 * Math.abs(value))))
      throw new Error("deriv could not resolve the slope at this precision")
    return Math.abs(value) <= 4 * noise ? 0 : settle(finite(value, "deriv"), 11)
  }
  let previous: number | undefined
  let previousJump: number | undefined
  let previousNoise = 0
  let previousSideNoise = 0
  let persistentJump = false
  let previousExtrapolated: number | undefined
  let previousExtrapolatedNoise = 0
  let stableExtrapolated = 0
  let stable = 0
  let maxAbsSample = Math.abs(center)
  let firstJump: number | undefined
  let lastJump = 0
  for (let attempt = 0; attempt < 14; attempt++, h *= 0.37) {
    if (x + h === x || x - h === x) break
    const plus = finite(f(x + h), "deriv"),
      minus = finite(f(x - h), "deriv")
    const farPlus = finite(f(x + 2 * h), "deriv"),
      farMinus = finite(f(x - 2 * h), "deriv")
    maxAbsSample = Math.max(maxAbsSample, Math.abs(plus), Math.abs(minus), Math.abs(farPlus), Math.abs(farMinus))
    // Subtract before applying stencil weights: large, nearly equal values
    // can have a small derivative even though 8 * f(x) would overflow.
    observedVariation ||= plus !== center || minus !== center || farPlus !== center || farMinus !== center
    const d = ((plus - minus) * (2 / 3) - (farPlus - farMinus) / 12) / h
    const left = (center - minus) / h,
      right = (plus - center) / h
    if ((left > 0 && right > 0) || (left < 0 && right < 0)) monotoneChange = true
    const jump = Math.abs(left - right)
    if (firstJump === undefined) firstJump = jump
    lastJump = jump
    const noise = (32 * Number.EPSILON * Math.max(Math.abs(center), Math.abs(plus), Math.abs(minus))) / h
    const sideNoise = noise / 8
    const tolerance = Math.max(1e-7 * Math.max(Math.abs(d), Math.abs(previous ?? 0)), noise, Number.MIN_VALUE)
    // Agreement across unrelated step sizes and from both sides is required.
    // A smooth stationary point has shrinking one-sided differences; a corner
    // keeps the same jump at every scale, even when its amplitude is tiny.
    if (
      previousJump === undefined &&
      jump > Math.max(sideNoise, 1e-4 * Math.max(Math.abs(left), Math.abs(right), Math.abs(d)))
    )
      persistentJump = true
    if (previousJump !== undefined && jump > sideNoise && previousJump > previousSideNoise)
      persistentJump = jump >= previousJump * 0.8
    const sidesAgree =
      !persistentJump &&
      (jump <= Math.max(noise, 1e-4 * Math.max(Math.abs(left), Math.abs(right), Math.abs(d))) ||
        (previousJump !== undefined && jump < previousJump * 0.8))
    if (previous !== undefined && Math.abs(d - previous) <= tolerance && sidesAgree) stable++
    else stable = 0
    // Within rounding noise of zero is zero (a stationary point such as the
    // vertex of a parabola), not 3.46e-12.
    if (stable >= 2) return finish(d, noise)
    if (previous !== undefined) {
      // The five-point stencil has fourth-order truncation error. Compare
      // independently extrapolated values so a smooth zero derivative need
      // not be rejected just because the raw error shrinks toward zero.
      const decay = 0.37 ** 4
      const extrapolated = (d - decay * previous) / (1 - decay)
      const extrapolatedNoise = Math.max(
        noise,
        previousNoise,
        64 * Number.EPSILON * Math.max(Math.abs(d), Math.abs(previous)),
      )
      const extrapolatedTolerance = Math.max(
        extrapolatedNoise,
        previousExtrapolatedNoise,
        1e-7 * Math.max(Math.abs(extrapolated), Math.abs(previousExtrapolated ?? 0)),
        Number.MIN_VALUE,
      )
      if (
        previousExtrapolated !== undefined &&
        sidesAgree &&
        Math.abs(extrapolated - previousExtrapolated) <= extrapolatedTolerance
      )
        stableExtrapolated++
      else stableExtrapolated = 0
      if (stableExtrapolated >= 2) return finish(extrapolated, extrapolatedNoise)
      previousExtrapolated = extrapolated
      previousExtrapolatedNoise = extrapolatedNoise
    }
    previous = d
    previousJump = jump
    previousNoise = noise
    previousSideNoise = sideNoise
  }
  // Identically zero functions with floating-point cancellation around 0
  // (e.g. sin(2x) - 2*sin(x)*cos(x)) have every sample within a few ULPs of 0
  // and their finite-difference jump grows as O(eps/h) rather than staying constant like a corner.
  if (
    maxAbsSample <= 16 * Number.EPSILON &&
    (lastJump === 0 || (firstJump !== undefined && lastJump > firstJump * 100))
  )
    return 0
  throw new Error(
    "deriv could not verify a derivative here — the function may have a corner, discontinuity, or oscillate too quickly",
  )
}

export function integral(f: RealFn, a: number, b: number): number {
  if (a === b) return 0
  // Opposite large finite endpoints can have an infinite difference. Splitting
  // at zero keeps each width representable without changing the integral.
  if (!Number.isFinite(b - a) && Number.isFinite(a) && Number.isFinite(b))
    return finite(integral(f, a, 0) + integral(f, 0, b), "integrate")
  const simpson = (from: number, to: number, panels: number) => {
    const h = (to - from) / panels
    const first = finite(f(from), "integrate"),
      last = finite(f(to), "integrate")
    let scale = 0,
      sum = 0,
      magnitude = 0,
      correction = 0,
      magnitudeCorrection = 0
    const add = (sample: number, weight: number) => {
      const size = Math.abs(sample)
      if (size > scale) {
        const ratio = scale / size
        sum *= ratio
        magnitude *= ratio
        correction *= ratio
        magnitudeCorrection *= ratio
        scale = size
      }
      if (scale === 0) return
      const weighted = (sample / scale) * (weight / (3 * panels))
      const magnitudeValue = Math.abs(weighted) - magnitudeCorrection
      const nextMagnitude = magnitude + magnitudeValue
      magnitudeCorrection = nextMagnitude - magnitude - magnitudeValue
      magnitude = nextMagnitude
      const value = weighted - correction
      const next = sum + value
      correction = next - sum - value
      sum = next
    }
    add(first, 1)
    for (let i = 1; i < panels; i++) {
      add(finite(f(from + i * h), "integrate"), i % 2 ? 4 : 2)
    }
    add(last, 1)
    const width = to - from
    return {
      value: finite(scale * (width * sum), "integrate"),
      magnitude: finite(scale * (Math.abs(width) * magnitude), "integrate"),
    }
  }
  let previous: ReturnType<typeof simpson> | undefined,
    stable = 0
  // Unrelated grids avoid accepting the same aliased samples at every refinement.
  for (const panels of [32, 74, 162, 350, 754, 1618, 3478, 7466]) {
    const result = simpson(a, b, panels)
    const scale = Math.max(
      result.magnitude,
      previous?.magnitude ?? 0,
      Math.abs(result.value),
      Math.abs(previous?.value ?? 0),
      Number.MIN_VALUE,
    )
    if (previous !== undefined && Math.abs(result.value - previous.value) <= 1e-10 * scale) stable++
    else stable = 0
    if (stable >= 2) {
      // A nonuniform split avoids accepting a waveform that aliases every
      // regular refinement grid. Both halves use the same Simpson accuracy.
      const split = a + (b - a) * 0.3819660112501051
      const left = simpson(a, split, panels),
        right = simpson(split, b, panels)
      const independent = left.value + right.value
      const verifyScale = Math.max(scale, left.magnitude + right.magnitude, Math.abs(independent))
      if (Math.abs(result.value - independent) <= 1e-10 * verifyScale) return settleIntegral(result.value, verifyScale)
      stable = 0
    }
    previous = result
  }
  // A corner or an endpoint such as sqrt(0) converges slowly on a uniform
  // grid. Refine only the intervals that contribute the largest error, then
  // verify against a second, independently partitioned adaptive estimate.
  const first = adaptiveIntegral(f, a, b, 0.3819660112501051)
  const second = adaptiveIntegral(f, a, b, 0.6180339887498949)
  if (first && second) {
    const scale = Math.max(
      first.magnitude,
      second.magnitude,
      Math.abs(first.value),
      Math.abs(second.value),
      Number.MIN_VALUE,
    )
    if (Math.abs(first.value - second.value) <= 1e-10 * scale) return settleIntegral(first.value, scale)
  }
  throw new Error(
    "integrate could not verify its accuracy — the function may oscillate too quickly or have a discontinuity",
  )
}

/** An integral within floating roundoff of zero is zero (sin over a full period);
 *  anything larger than roundoff — even below the quadrature tolerance — is real area. */
function settleIntegral(value: number, scale: number): number {
  return Math.abs(value) <= (Number.EPSILON / 2) * scale ? 0 : settle(value, 12)
}

interface Panel {
  from: number
  to: number
  first: number
  middle: number
  last: number
  quarter: number
  threeQuarter: number
  value: number
  error: number
  magnitude: number
}

/** Largest-error-first adaptive Simpson integration with bounded work. */
function adaptiveIntegral(
  f: RealFn,
  a: number,
  b: number,
  fraction: number,
): { value: number; magnitude: number } | null {
  const sample = (x: number) => finite(f(x), "integrate")
  const makePanel = (from: number, to: number, first: number, middle: number, last: number): Panel | null => {
    const half = from + (to - from) / 2
    const q1 = from + (half - from) / 2,
      q3 = half + (to - half) / 2
    if (q1 === from || q3 === to || half === from || half === to) return null
    const quarter = sample(q1),
      threeQuarter = sample(q3),
      width = to - from
    const scale = Math.max(Math.abs(first), Math.abs(quarter), Math.abs(middle), Math.abs(threeQuarter), Math.abs(last))
    const norm = (n: number) => (scale === 0 ? 0 : n / scale)
    const [f0, f1, f2, f3, f4] = [first, quarter, middle, threeQuarter, last].map(norm)
    const whole = (f0 + 4 * f2 + f4) / 6
    const left = (f0 + 4 * f1 + f2) / 12
    const right = (f2 + 4 * f3 + f4) / 12
    const refined = left + right
    const error = scale * (Math.abs(width) * (Math.abs(refined - whole) / 15))
    const value = finite(scale * (width * (refined + (refined - whole) / 15)), "integrate")
    const magnitude = finite(
      scale *
        (Math.abs(width) *
          ((Math.abs(f0) + 4 * Math.abs(f1) + 2 * Math.abs(f2) + 4 * Math.abs(f3) + Math.abs(f4)) / 12)),
      "integrate",
    )
    return { from, to, first, middle, last, quarter, threeQuarter, value, error, magnitude }
  }
  const heap: Panel[] = []
  const push = (panel: Panel) => {
    let i = heap.length
    heap.push(panel)
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2)
      if (heap[parent].error >= panel.error) break
      heap[i] = heap[parent]
      i = parent
    }
    heap[i] = panel
  }
  const pop = (): Panel => {
    const result = heap[0],
      last = heap.pop()!
    if (heap.length) {
      let i = 0
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1
        if (child + 1 < heap.length && heap[child + 1].error > heap[child].error) child++
        if (heap[child].error <= last.error) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = last
    }
    return result
  }
  const split = a + (b - a) * fraction
  const fa = sample(a),
    fs = sample(split),
    fb = sample(b)
  const first = makePanel(a, split, fa, sample(a + (split - a) / 2), fs)
  const second = makePanel(split, b, fs, sample(split + (b - split) / 2), fb)
  if (!first || !second) return null
  push(first)
  push(second)
  let value = first.value + second.value,
    magnitude = first.magnitude + second.magnitude,
    error = first.error + second.error
  while (heap.length < 4096) {
    const scale = Math.max(Math.abs(value), magnitude, Number.MIN_VALUE)
    // Require several subdivisions even for apparently exact coarse samples;
    // this reduces the chance that a periodic waveform aliases the probes.
    if (heap.length >= 16 && error <= 1e-12 * scale) return { value, magnitude }
    const current = pop(),
      middle = current.from + (current.to - current.from) / 2
    const left = makePanel(current.from, middle, current.first, current.quarter, current.middle)
    const right = makePanel(middle, current.to, current.middle, current.threeQuarter, current.last)
    if (!left || !right) return null
    value += left.value + right.value - current.value
    magnitude += left.magnitude + right.magnitude - current.magnitude
    error = Math.max(0, error + left.error + right.error - current.error)
    push(left)
    push(right)
  }
  return null
}
