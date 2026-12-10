/**
 * Lazy builtins (deriv, solve, plot, …) receive their arguments unevaluated so
 * they can read `x` as a variable instead of a value. Each lazy-call module
 * returns this sentinel when a call isn't one of its own.
 */
export const NOT_LAZY: unique symbol = Symbol("not a lazy call")
