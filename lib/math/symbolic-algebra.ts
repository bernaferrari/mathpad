/**
 * Symbolic algebra on parser ASTs: simplify, expand, factor, differentiate,
 * integrate, solve, series and limits. Works purely on syntax trees — no
 * evaluation — so unbound identifiers stay symbolic.
 *
 * This module is the public API. The implementation is split by topic:
 * symbolic-core (budget, terms, simplify, expand, print), symbolic-factor,
 * symbolic-calculus, symbolic-solve and symbolic-limits.
 */

export { simplifyAst, expandAst, formatSymbolicAst } from "./symbolic-core"
export { polynomialDense, factorAst } from "./symbolic-factor"
export {
  differentiateAst,
  dependsOn,
  integrateAst,
  type SymbolicStep,
  differentiateWithSteps,
  integrateWithSteps,
} from "./symbolic-calculus"
export { symbolicSolve } from "./symbolic-solve"
export { taylorAst, limitSymbolic } from "./symbolic-limits"
