/**
 * Tests inspect engine values of many shapes (regression fits, data frames,
 * matrices) without narrowing them first. Application code must narrow
 * `unknown` with guards; tests opt out here, in one visible place, instead of
 * scattering `any` through the suite.
 */
export type Loose = any

export function loose(value: unknown): Loose {
  return value
}
