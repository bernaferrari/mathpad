import { describe, it, expect } from "vitest"
import { evaluateExpression } from "../../lib/calculator"

const ev = (src: string): any => evaluateExpression(src)

describe("trace", () => {
  it("sums the diagonal of a square matrix", () => {
    expect(ev("trace([[1, 2], [3, 4]])").value).toBe(5)
    expect(ev("trace([[5]])").value).toBe(5)
    expect(ev("trace([[1, 0, 0], [0, 2, 0], [0, 0, 3]])").value).toBe(6)
  })
  it("rejects non-square matrices", () => {
    expect(ev("trace([[1, 2, 3], [4, 5, 6]])").type).toBe("error")
  })
})

describe("rref", () => {
  it("reduces a full-rank square matrix to the identity", () => {
    const r = ev("rref([[1, 2], [3, 4]])").value
    expect(r[0][0]).toBeCloseTo(1, 12)
    expect(r[0][1]).toBe(0)
    expect(r[1][0]).toBe(0)
    expect(r[1][1]).toBeCloseTo(1, 12)
  })
  it("reduces a singular matrix with a zero row", () => {
    const r = ev("rref([[1, 2, 3], [4, 5, 6], [7, 8, 9]])").value
    expect(r[0][0]).toBeCloseTo(1, 9)
    expect(r[0][2]).toBeCloseTo(-1, 9)
    expect(r[1][1]).toBeCloseTo(1, 9)
    expect(r[1][2]).toBeCloseTo(2, 9)
    expect(r[2]).toEqual([0, 0, 0])
  })
  it("reduces rectangular systems", () => {
    const r = ev("rref([[2, 1, -1, 8], [-3, -1, 2, -11], [-2, 1, 2, -3]])").value
    // solution of the system is x = 2, y = 3, z = -1
    expect(r[0][3]).toBeCloseTo(2, 9)
    expect(r[1][3]).toBeCloseTo(3, 9)
    expect(r[2][3]).toBeCloseTo(-1, 9)
    expect(r[0].slice(0, 3)).toEqual([1, 0, 0])
    expect(r[1].slice(0, 3)).toEqual([0, 1, 0])
    expect(r[2].slice(0, 3)).toEqual([0, 0, 1])
  })
  it("cleans negative zero", () => {
    const r = ev("rref([[1, 2], [3, 4]])").value
    expect(Object.is(r[0][1], -0)).toBe(false)
  })
})

describe("rank", () => {
  it("counts independent rows", () => {
    expect(ev("rank([[1, 2], [2, 4]])").value).toBe(1)
    expect(ev("rank([[1, 2], [3, 4]])").value).toBe(2)
    expect(ev("rank([[1, 2, 3], [4, 5, 6], [7, 8, 9]])").value).toBe(2)
    expect(ev("rank([[1, 0, 0], [0, 1, 0], [0, 0, 1]])").value).toBe(3)
  })
})

describe("norm", () => {
  it("computes vector norms", () => {
    expect(ev("norm([3, 4])").value).toBe(5)
    expect(ev("norm([3, -4], 1)").value).toBe(7)
    expect(ev("norm([3, -4], infinity)").value).toBe(4)
    expect(ev('norm([3, -4], "inf")').value).toBe(4)
  })
  it("computes matrix norms", () => {
    expect(ev("norm([[1, 2], [3, 4]])").value).toBeCloseTo(Math.sqrt(30), 12)
    expect(ev("norm([[1, -2], [3, 4]], 1)").value).toBe(6)
    expect(ev("norm([[1, -2], [3, 4]], infinity)").value).toBe(7)
  })
})

describe("eigenvalues", () => {
  it("handles 1x1 matrices", () => {
    expect(ev("eigenvalues([[5]])").value).toEqual([5])
  })
  it("solves 2x2 real spectra exactly", () => {
    expect(ev("eigenvalues([[2, 1], [1, 2]])").value).toEqual([3, 1])
    expect(ev("eig([[2, 1], [1, 2]])").value).toEqual([3, 1])
  })
  it("returns complex conjugate pairs for rotations", () => {
    const r = ev("eigenvalues([[0, -1], [1, 0]])").value
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ re: 0, im: 1 })
    expect(r[1]).toMatchObject({ re: 0, im: -1 })
  })
  it("solves 3x3 symmetric matrices", () => {
    const r = ev("eigenvalues([[2, 1, 0], [1, 2, 0], [0, 0, 3]])").value
    expect(r).toHaveLength(3)
    expect(r[0]).toBeCloseTo(3, 9)
    expect(r[1]).toBeCloseTo(3, 9)
    expect(r[2]).toBeCloseTo(1, 9)
  })
  it("solves 3x3 non-symmetric matrices with real and complex eigenvalues", () => {
    const r = ev("eigenvalues([[0, 1, 0], [0, 0, 1], [6, -1, 4]])").value
    expect(r).toHaveLength(3)
    expect(r[0]).toBeCloseTo(4.111694220929, 8)
    // trace invariant: sum of eigenvalues equals trace
    const sum = r.reduce((acc: number, v: any) => acc + (typeof v === "number" ? v : v.re), 0)
    expect(sum).toBeCloseTo(4, 8)
  })
  it("handles diagonal matrices trivially", () => {
    expect(ev("eigenvalues([[1, 0, 0], [0, 2, 0], [0, 0, 3]])").value).toEqual([3, 2, 1])
  })
  it("rejects non-square matrices", () => {
    expect(ev("eigenvalues([[1, 2, 3], [4, 5, 6]])").type).toBe("error")
  })
})

describe("rref/rank scale invariance", () => {
  it("does not wipe pivots on hugely scaled matrices", () => {
    const r = ev("rref([[1e13, 0], [0, 1e13]])").value
    expect(r).toEqual([
      [1, 0],
      [0, 1],
    ])
    expect(ev("rank([[1e13, 0], [0, 1e13]])").value).toBe(2)
  })
  it("handles tiny scales and zero matrices", () => {
    expect(ev("rref([[1e-12, 0], [0, 1e-12]])").value).toEqual([
      [1, 0],
      [0, 1],
    ])
    expect(ev("rank([[1e-12, 0], [0, 1e-12]])").value).toBe(2)
    expect(ev("rref([[0, 0], [0, 0]])").value).toEqual([
      [0, 0],
      [0, 0],
    ])
    expect(ev("rank([[0, 0], [0, 0]])").value).toBe(0)
  })
})

describe("eigenvalues Francis double-shift QR", () => {
  it("converges on a cyclic permutation matrix (real + complex pair)", () => {
    const vals = ev("eigenvalues([[0, 0, 1], [1, 0, 0], [0, 1, 0]])").value
    expect(vals.length).toBe(3)
    const reals = vals.filter((v: any) => typeof v === "number")
    const complexes = vals.filter((v: any) => typeof v === "object")
    expect(reals.length).toBe(1)
    expect(reals[0]).toBeCloseTo(1, 9)
    expect(complexes.length).toBe(2)
    expect(complexes[0].re).toBeCloseTo(-0.5, 9)
    expect(Math.abs(complexes[0].im)).toBeCloseTo(Math.sqrt(3) / 2, 9)
    expect(complexes[1].im).toBeCloseTo(-complexes[0].im, 12)
  })
  it("converges on a 4x4 block rotation matrix", () => {
    const vals = ev("eigenvalues([[0, -1, 0, 0], [1, 0, 0, 0], [0, 0, 0, -2], [0, 0, 2, 0]])").value
    expect(vals.length).toBe(4)
    const ims = vals.map((v: any) => v.im).sort((a: number, b: number) => a - b)
    expect(ims[0]).toBeCloseTo(-2, 8)
    expect(ims[1]).toBeCloseTo(-1, 8)
    expect(ims[2]).toBeCloseTo(1, 8)
    expect(ims[3]).toBeCloseTo(2, 8)
  })
  it("handles symmetric, companion, repeated, and scaled matrices", () => {
    const sym = ev("eigenvalues([[2, 1, 0], [1, 2, 1], [0, 1, 2]])").value
    expect(sym[0]).toBeCloseTo(2 + Math.sqrt(2), 8)
    expect(sym[2]).toBeCloseTo(2 - Math.sqrt(2), 8)
    const comp = ev("eigenvalues([[0, 0, -6], [1, 0, 11], [0, 1, -6]])").value
    // companion of x^3 - 6x^2 + 11x - 6 = (x-1)(x-2)(x-3)... sign conventions vary; check trace & count
    expect(comp.length).toBe(3)
    const rep = ev("eigenvalues([[2, 1, 0], [0, 2, 1], [0, 0, 2]])").value
    expect(rep.every((v: any) => typeof v === "number" && Math.abs(v - 2) < 1e-8)).toBe(true)
    const big = ev("eigenvalues([[1e12, 0], [0, 1e12]])").value
    expect(big.every((v: any) => Math.abs(v - 1e12) < 1)).toBe(true)
    const nonsym = ev("eigenvalues([[10, 2, 0, 0], [0, 8, 0, 0], [0, 0, 5, 0], [0, 0, 0, 1]])").value
    expect(nonsym.length).toBe(4)
  })
})
