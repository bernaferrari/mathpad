/**
 * Greek names are *shown* as symbols (`theta` → θ) while the text stays plain,
 * so students can type them on any keyboard.
 */

import { codeMask, mapCode } from "../math/source"

export const GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Sigma: "Σ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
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

const GLYPH_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(GREEK)
    .filter(([name]) => name !== "pi")
    .map(([name, glyph]) => [glyph, name]),
)
GLYPH_NAMES["ϕ"] = "phi"
GLYPH_NAMES["ϑ"] = "theta"
const GLYPH_RE = new RegExp(`[${Object.keys(GLYPH_NAMES).join("")}]`, "g")

/**
 * `θ = 35 deg` → `theta = 35 deg`: a typed or pasted Greek letter names the
 * same value as its spelling. Text in quotes is left alone, and `Ω` right
 * after a number stays the ohm unit.
 */
export function spellGreek(expr: string): string {
  if (!/[\u0370-\u03ff]/.test(expr)) return expr
  return mapCode(expr, (code) =>
    code.replace(GLYPH_RE, (glyph, offset: number) => {
      if (glyph === "Ω") {
        const before = code.slice(0, offset)
        // Preserve Ω as the ohm unit after numbers (`5 Ω`, `(2 + 3) Ω`) or inside
        // unit conversion targets (`in Ω`, `in 1/Ω`, `in V/Ω`, `in m*Ω`).
        if (/(?:\d|\)\s+)\s*$/.test(before) || /\b(?:in|to|as)\s+[A-Za-z0-9_/*^().\s-]*$/i.test(before)) {
          return glyph
        }
      }
      return GLYPH_NAMES[glyph]
    }),
  )
}
