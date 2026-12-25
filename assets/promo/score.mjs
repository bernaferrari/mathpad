// 120 bpm. A struck electric piano, soft bass, brushed rhythm and UI accents.
export function score() {
  const rate = 48000,
    mix = new Float32Array(rate * 40)
  let seed = 92
  function sound(start, duration, volume, pan, fn) {
    for (let i = 0; i < duration * rate; i++) {
      const j = 2 * (Math.round(start * rate) + i)
      if (j >= mix.length) break
      const t = i / rate
      const v = fn(t) * volume * Math.min(1, t * 500, (duration - t) * 40)
      mix[j] += v * (1 - pan)
      mix[j + 1] += v * (1 + pan)
    }
  }
  const { sin, exp, PI, tanh } = Math
  function note(at, midi, vol, pan = 0, decay = 3) {
    const w = 2 * PI * 440 * 2 ** ((midi - 69) / 12)
    sound(at, 2.8, vol, pan, (t) => {
      const a = w * t
      return (
        exp(-t * decay) *
        (sin(a + 0.54 * exp(-8 * t) * sin(2.003 * a)) + 0.24 * sin(a * 1.003) + 0.13 * sin(a * 3.01) * exp(-5 * t))
      )
    })
  }
  function brush(at, len, v, p = 0) {
    let low = 0
    sound(at, len, v, p, (t) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const n = seed / 2147483648 - 1
      low += 0.52 * (n - low)
      return (n - low) * exp((-6 * t) / len)
    })
  }
  const chords = [
    [38, 57, 61, 64, 66],
    [42, 57, 61, 64, 69],
    [35, 54, 57, 62, 66],
    [31, 54, 59, 62, 69],
    [38, 57, 61, 64, 66],
    [33, 55, 59, 61, 64],
    [35, 54, 57, 62, 66],
    [31, 54, 57, 59, 62],
    [38, 57, 61, 64, 66],
    [38, 54, 57, 61, 64],
  ]
  const melody = [
    [74, 78, 81],
    [76, 73, 69],
    [71, 74, 78],
    [83, 81, 78],
    [76, 74, 69],
    [73, 76, 81],
    [83, 86, 90],
    [88, 86, 81],
    [78, 76, 74],
    [],
  ]
  chords.forEach(([root, ...ch], bar) => {
    const b = bar * 2
    if (bar < 9) {
      note(b, root, 0.19, 0, 1.8)
      ch.forEach((n, j) => note(b + j * 0.026, n, 0.061, (j - 1.5) * 0.28, 1.55))
      if (bar < 8) {
        note(b + 1.26, root + 12, 0.088)
        for (let k = 0; k < 8; k++)
          brush(b + k * 0.25 + (k % 2) * 0.024, 0.105, k % 2 ? 0.036 : 0.018, k % 2 ? 0.4 : -0.4)
        for (const beat of [0, 1.25])
          sound(b + beat, 0.32, 0.23, 0, (t) => sin(321 * t + 19 * (1 - exp(-32 * t))) * exp(-13 * t))
        for (const beat of [0.5, 1.5]) brush(b + beat, 0.21, 0.093)
      }
    }
    melody[bar].forEach((n, i) => note(b + [0.25, 0.78, 1.5][i], n, 0.092, i * 0.25 - 0.25, 2.6))
  })
  for (const a of [3, 4, 5])
    for (let i = 0; i < 8; i++) {
      brush(a + i * 0.079, 0.045, 0.09)
      note(a + i * 0.079, 80 + (i % 3), 0.023, 0, 48)
    }
  for (const a of [5.85, 7, 11.75, 12.25, 12.75, 16.15]) {
    brush(a, 0.07, 0.12)
    note(a, 86, 0.08)
    note(a + 0.095, 93, 0.048, 0.35)
  }
  for (let j = 0; j < mix.length; j++) mix[j] = 0.91 * tanh(1.55 * mix[j]) * Math.min(1, (mix.length - j) / 80000)
  return Buffer.from(mix.buffer)
}
