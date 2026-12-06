/** Exact metadata carried alongside the public number and across worker messages. */
export interface ExactIntegers {
  [index: number]: string | ExactIntegers
}

export type ExactFraction = readonly [numerator: string, denominator: string]
export interface MonomialFactor {
  kind: "monomial"
  piPower: number
  ePower: number
  /** Reduced positive radicands, or 1 when absent. */
  square: number
  cube: number
}

export type SymbolicFactor = MonomialFactor | { kind: "log"; prime: number }

export interface ExactTerm {
  coefficient: ExactFraction
  factor: SymbolicFactor
}

export function factorKey(factor: SymbolicFactor): string {
  return factor.kind === "log"
    ? `l:${factor.prime}`
    : `m:${factor.piPower}:${factor.ePower}:${factor.square}:${factor.cube}`
}

export type ExactValue =
  | { kind: "fraction"; fraction: ExactFraction }
  | { kind: "symbolic"; terms: readonly ExactTerm[] }

const fractionSize = (fraction: ExactFraction) => fraction[0].length + fraction[1].length

export function isCompactExact(value: ExactValue): boolean {
  if (value.kind === "fraction") return fractionSize(value.fraction) <= 48
  return (
    value.terms.reduce((length, term) => length + fractionSize(term.coefficient) + factorKey(term.factor).length, 0) <=
    144
  )
}

function sameFraction(a: ExactFraction, b: ExactFraction): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

export function sameExactValue(a: ExactValue | undefined, b: ExactValue | undefined): boolean {
  if (a === b) return true
  if (a?.kind === "fraction" && b?.kind === "fraction") return sameFraction(a.fraction, b.fraction)
  if (a?.kind !== "symbolic" || b?.kind !== "symbolic" || a.terms.length !== b.terms.length) return false
  return a.terms.every((term, i) => {
    const other = b.terms[i]
    return factorKey(term.factor) === factorKey(other.factor) && sameFraction(term.coefficient, other.coefficient)
  })
}
