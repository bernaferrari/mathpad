/**
 * Greek names are *shown* as symbols (`theta` → θ) while the text stays plain,
 * so students can type them on any keyboard.
 */

import { codeMask, mapCode } from "../math/source"

export const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ",
  eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ",
  nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ",
  upsilon: "υ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
}

/** Whole-word identifiers outside string literals. */
const WORD_RE = /\b[A-Za-z_]\w*\b/g

/** `theta` → `θ`; other names unchanged. */
export function prettyName(name: string): string {
  return Object.hasOwn(GREEK, name) ? GREEK[name] : name
}

/** Replace Greek names inside an expression (skips "quoted" text). */
export function greekify(expr: string): string {
  return mapCode(expr, (code) => code.replace(WORD_RE, prettyName))
}

/** Positions of Greek names in a line: [start, end, glyph]. */
export function findGreek(text: string): [number, number, string][] {
  const out: [number, number, string][] = []
  for (const m of codeMask(text).matchAll(WORD_RE)) {
    const glyph = Object.hasOwn(GREEK, m[0]) ? GREEK[m[0]] : undefined
    if (glyph) out.push([m.index!, m.index! + m[0].length, glyph])
  }
  return out
}
