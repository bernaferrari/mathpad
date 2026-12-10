import { describe, it, expect } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { resolveUnit } from "../../lib/math/units"
import { formatValue } from "../../lib/notebook/format"

const ev = (src: string, vars: any = {}) => evaluateExpression(src, vars)
const shown = (src: string, vars: any = {}) => {
  const r = ev(src, vars)
  if (r.type === "error") throw new Error(`${src} -> error: ${r.value}`)
  return formatValue(r.value, (r as any).unit)
}
const quantityOf = (src: string) => {
  const r: any = ev(src)
  if (r.type === "error") throw new Error(`${src} -> error: ${r.value}`)
  const v = r.value
  if (v && typeof v === "object" && v.__custom_type === "quantity") return `${v.val} ${v.unit}`
  return `${v}`
}

describe("dimensional units", () => {
  it("multiplies and divides quantities dimensionally", () => {
    expect(quantityOf("5 m * 3 m")).toBe("15 m^2")
    expect(quantityOf("10 cm * 5 cm")).toBe("50 cm^2")
    expect(quantityOf("2 m * 50 cm")).toBe("1 m^2")
    expect(quantityOf("10 m / 2 s^2")).toBe("5 m/s^2")
    expect(quantityOf("5 kg * 9.8 m/s^2")).toBe("49 N")
    expect(quantityOf("10 N * 5 m")).toBe("50 J")
    expect(quantityOf("100 J / 5 s")).toBe("20 W")
    expect(quantityOf("200 N / 4 m^2")).toBe("50 Pa")
    expect(quantityOf("1 / 0.5 s")).toBe("2 Hz")
    expect(quantityOf("12 V * 2 A")).toBe("24 W")
    expect(quantityOf("12 V / 2 A")).toBe("6 ohm")
  })

  it("cancels units and preserves written forms", () => {
    expect(quantityOf("100 km / 2 hr")).toBe("50 km/hr")
    expect(quantityOf("50 km/h * 2 h")).toBe("100 km")
    expect(quantityOf("3 kg * 2 usd/kg")).toBe("6 usd")
    expect(quantityOf("2 hr * 10 eur/hr")).toBe("20 eur")
    expect(quantityOf("10 m / 2 m")).toBe("5")
    expect(quantityOf("1000 m / 1 km")).toBe("1")
  })

  it("distinguishes case-sensitive unit symbols in literals and conversion targets", () => {
    expect(shown("1 ML in L")).toBe("1,000,000 L")
    expect(shown("1 mL in L")).toBe("0.001 L")
    expect(shown("1 ml in L")).toBe("0.001 L")
    expect(shown("1 L in ML")).toBe("0.000001 ML")
    expect(shown("1 MB in Mb")).toBe("8 Mb")
    expect(shown("1 mW in MW")).toBe("1 × 10⁻⁹ MW")
    expect(ev("1 mg in MG").type).toBe("error")
  })

  it("connects volume to length cubed", () => {
    expect(shown("1 m^3 in L")).toBe("1,000 L")
    expect(shown("10 cm * 10 cm * 10 cm in L")).toBe("1 L")
    expect(shown("100 cm^2 in m^2")).toBe("0.01 m²")
  })

  it("takes powers and roots of quantities", () => {
    expect(quantityOf("sqrt(25 m^2)")).toBe("5 m")
    expect(quantityOf("sqrt(25 cm^2)")).toBe("5 cm")
    expect(quantityOf("cbrt(27 m^3)")).toBe("3 m")
    expect(quantityOf("(2 m)^3")).toBe("8 m^3")
  })

  it("converts compound and derived units", () => {
    expect(shown("1 atm in kPa")).toBe("101.325 kPa")
    expect(shown("1 kWh in MJ")).toBe("3.6 MJ")
    expect(shown("10 kg*m/s^2 in N")).toBe("10 N")
    expect(quantityOf("5 m²")).toBe("5 m^2")
    expect(quantityOf("9.8 m/s^2")).toBe("9.8 m/s^2")
    expect(quantityOf("5 kg*m/s^2")).toBe("5 N")
  })

  it("rejects incompatible conversions", () => {
    expect(ev("5 m in kg").type).toBe("error")
    expect(ev("5 m^2 in m").type).toBe("error")
  })

  it("lets variables shadow single-letter units", () => {
    expect(ev("N + 5", { N: 10 }).value).toBe(15)
  })
})

describe("N×N linear systems", () => {
  it("solves 3×3 and 4×4 systems", () => {
    expect(ev('solve(["x + y + z = 6", "2x - y + z = 3", "x + 2y - z = 2"])').value).toBe("x = 1, y = 2, z = 3")
    expect(
      ev('solve(["w + x + y + z = 10", "2w - x + y - z = 2", "w + 2x - y + z = 6", "w + x + 2y - z = 7"])').value,
    ).toMatch(/^w = [^,]+, x = [^,]+, y = [^,]+, z = [^,]+$/)
  })
  it("rejects singular systems", () => {
    expect(ev('solve(["x + y + z = 6", "2x + 2y + 2z = 12", "x - y + z = 2"])').type).toBe("error")
  })
  it("solves with linsolve", () => {
    expect(ev("linsolve([[2, 1], [1, -1]], [5, 1])").value).toEqual([2, 1])
  })
})

describe("periodic trig solving", () => {
  it("solves sin/cos/tan with periodic notice", () => {
    const s = ev("sin(x) = 0.5")
    expect((s as any).notice).toMatch(/periodic/)
    expect((s.value as number[]).length).toBe(2)
    expect((s.value as number[])[0]).toBeCloseTo(Math.PI / 6, 9)
    const c = ev("cos(x) = 0.5")
    expect((c.value as number[])[0]).toBeCloseTo(Math.PI / 3, 9)
    const t = ev("tan(x) = 1")
    expect(Array.isArray(t.value) ? (t.value as number[])[0] : t.value).toBeCloseTo(Math.PI / 4, 9)
  })
  it("returns the branch closest to a guess", () => {
    expect(ev('solve("sin(2*pi*x) = 0", "x", 0.1)').value).toBeCloseTo(0, 9)
    expect(ev('solve("sin(x) = 0.5", "x", 3)').value).toBeCloseTo(Math.PI - Math.PI / 6, 6)
  })
  it("rejects impossible trig equations", () => {
    expect(ev("sin(x) = 2").type).toBe("error")
  })
})

describe("symbolic calculus and algebra", () => {
  it("differentiates symbolically", () => {
    expect(ev("deriv(x^2, x)").value).toBe("2x")
    expect(ev("deriv(sin(3x), x)").value).toBe("3cos(3x)")
    expect(ev("deriv(x^3 + 2x^2 - 5x + 1, x)").value).toBe("3x^2 + 4x - 5")
    expect(ev("diff(exp(2x), x)").value).toBe("2exp(2x)")
    expect(ev("deriv('x^2', 'x')").value).toBe("2x")
  })
  it("differentiates numerically at a point", () => {
    expect(ev("deriv(x^2, x, 3)").value).toBeCloseTo(6, 6)
    expect(ev("deriv(sin, 0)").value).toBeCloseTo(1, 6)
  })
  it("integrates symbolically", () => {
    expect(ev("integrate(x^2, x)").value).toBe("x^3 / 3 + C")
    expect(ev("integrate(sin(2x), x)").value).toBe("-cos(2x) / 2 + C")
    expect(ev("integrate(1/x, x)").value).toBe("ln(abs(x)) + C")
  })
  it("integrates numerically with bounds", () => {
    expect(ev("integrate(t^2, t, 0, 3)").value).toBeCloseTo(9, 5)
    expect(ev("integrate(sin, 0, pi)").value).toBeCloseTo(2, 6)
  })
  it("keeps signs through negatives in denominators and powers", () => {
    expect(ev("simplify(1 / (-x))").value).toBe("-1 / x")
    expect(ev("simplify((-x)^2)").value).toBe("x^2")
    expect(ev("simplify((-x)^3)").value).toBe("-x^3")
    expect(ev("simplify(1/((-x)^2))").value).toBe("1 / x^2")
    // 0^(-1) is undefined — must not collapse to 0
    expect(ev("simplify(0^(-1))").value).not.toBe("0")
  })
  it("integrates with correct coefficients and parseable products", () => {
    expect(ev("integrate(1 / cos(2x)^2, x)").value).toBe("tan(2x) / 2 + C")
    expect(ev("integrate(ln(x), x)").value).toBe("x * ln(x) - x + C")
  })
  it("factors decimal and rational-root polynomials cleanly", () => {
    expect(ev("factor(0.5x^2 + x + 0.5)").value).toBe("0.5(x + 1)^2")
    expect(ev("factor(2x^2 - 5x + 2)").value).toBe("(2x - 1)(x - 2)")
  })
  it("validates plot ranges and breaks at singularities", () => {
    expect(ev("plot(x^2, 5, -5)").type).toBe("error")
    expect(ev("plot(x^2, 5, -5)").value).toContain("min must be less than max")
    expect(ev("parametric(cos(t), sin(t), 3, 1)").type).toBe("error")
    expect(ev("polar(2, 4, 1)").type).toBe("error")
    expect(ev('implicit("x^2 + y^2 = 25", 5, -5)').type).toBe("error")
    const p: any = ev("parametric(1/t, t, -1, 1)")
    expect(p.value.data.some((d: any) => d.y === null)).toBe(true)
  })
  it("accepts == in implicit equations quoted and unquoted", () => {
    const q: any = ev('implicit("x^2 + y^2 == 25")')
    expect(q.type).toBe("plot")
    expect(q.value.segments.length).toBeGreaterThan(20)
    const u: any = ev("implicit(x^2 + y^2 == 25)")
    expect(u.type).toBe("plot")
    expect(u.value.segments.length).toBeGreaterThan(20)
  })
  it("simplifies, expands, and factors", () => {
    expect(ev("simplify(x^2 + 2x^2 - x)").value).toBe("3x^2 - x")
    expect(ev("simplify(2x + 3x)").value).toBe("5x")
    expect(ev("expand((x + 1)^3)").value).toBe("x^3 + 3x^2 + 3x + 1")
    expect(ev("factor(x^2 - 5x + 6)").value).toBe("(x - 2)(x - 3)")
    expect(ev("factor(x^2 - 9)").value).toBe("(x - 3)(x + 3)")
    expect(ev("factor(6x^3 + 9x^2)").value).toBe("3x^2(2x + 3)")
    expect(ev("factor(x^3 - 6x^2 + 11x - 6)").value).toBe("(x - 1)(x - 2)(x - 3)")
    expect(ev("factor(x^2 + 4x + 4)").value).toBe("(x + 2)^2")
    expect(ev("factor(2x^2 + 5x + 2)").value).toBe("(2x + 1)(x + 2)")
  })
})

describe("indexed sum/prod and piecewise", () => {
  it("evaluates indexed sums and products", () => {
    expect(ev("sum(i^2, i, 1, 5)").value).toBe(55)
    expect(ev("prod(k, k, 1, 5)").value).toBe(120)
    expect(ev("sum(i, i, 5, 1)").value).toBe(0)
    expect(ev("sum(1, 2, 3, 4)").value).toBe(10)
  })
  it("evaluates piecewise lazily", () => {
    expect(ev("piecewise(0, x == 0, 1/x, x > 0, -1)", { x: 0 }).value).toBe(0)
    expect(ev("piecewise(0, x == 0, 1/x, x > 0, -1)", { x: 4 }).value).toBe(0.25)
    expect(ev("piecewise(0, x == 0, 1/x, x > 0, -1)", { x: -2 }).value).toBe(-1)
  })
})

describe("dimensional unit canonicalization and cancellation", () => {
  const q = (src: string) => {
    const r: any = evaluateExpression(src, {})
    if (r.type === "error") return r.value
    const v = r.value
    return v?.__custom_type === "quantity" ? `${v.val} ${v.unit}` : v
  }
  it("parenthesizes multi-factor denominators so they re-parse correctly", () => {
    expect(q("10 Pa * 2 s")).toBe("20 kg/(m*s)")
    expect(q("1 / (2 m * 3 s)")).toBe(`${1 / 6} 1/(m*s)`)
    // the written form round-trips: kg/(m*s) is pressure·time, not (kg/m)*s
    const r: any = evaluateExpression("10 Pa * 2 s in kg/(m*s)", {})
    expect(r.type).not.toBe("error")
  })
  it("cancelling inverse units yields a plain number", () => {
    expect(q("(1 / 2 m) * 2 m")).toBe(1)
  })
  it("resolves Kelvin and underscored units inside compound units", () => {
    expect(resolveUnit("J/(kg*K)")?.dims).toEqual({ L: 2, T: -2, Th: -1 })
    expect(resolveUnit("J/(mol*K)")).not.toBeNull()
    expect(resolveUnit("W/(m*K)")).not.toBeNull()
    expect(resolveUnit("m^2/(s^2*K)")).not.toBeNull()
    expect(resolveUnit("metric_ton^2")).not.toBeNull()
    expect(resolveUnit("metric_ton/m^3")).not.toBeNull()
    // affine Celsius/Fahrenheit are still forbidden inside compounds
    expect(resolveUnit("J/(kg*C)")).toBeNull()
  })
  it("4184 J / (1 kg * 1 deltaK) in J/(kg*K)", () => {
    const r: any = evaluateExpression("4184 J / (1 kg * 1 deltaK) in J/(kg*K)", {})
    expect(r.type).not.toBe("error")
    expect(r.value?.val ?? r.value).toBeCloseTo(4184, 6)
  })
  it("standalone Kelvin conversion is unchanged", () => {
    const r: any = evaluateExpression("300 K in C", {})
    expect(r.value?.val ?? r.value).toBeCloseTo(26.85, 2)
  })
  it("cbrt of a negative quantity keeps the written unit", () => {
    expect(q("cbrt(-8 cm^3)")).toBe("-2 cm")
  })
})

describe("solver and builtins edge cases", () => {
  const err = (src: string) => {
    const r: any = evaluateExpression(src, {})
    return r.type === "error" ? String(r.value) : null
  }
  it("exp(x) with non-positive right side has no real solutions", () => {
    expect(err('solve("exp(x) = -5")')).toMatch(/No real solutions/i)
    expect(err('solve("exp(x) = 0")')).toMatch(/No real solutions/i)
  })
  it("periodic trig solutions have no duplicate root at the period boundary", () => {
    const r1: any = evaluateExpression('solve("sin(3x - pi) = 0")', {})
    const roots1 = r1.value as number[]
    expect(new Set(roots1.map((x) => x.toPrecision(12))).size).toBe(roots1.length)
    // cos(x - 2pi) = 1 has the single root x = 0 — the wrap cleanup must not
    // introduce a phantom duplicate at the period boundary
    const r2: any = evaluateExpression('solve("cos(x - 2*pi) = 1")', {})
    const roots2 = Array.isArray(r2.value) ? r2.value : [r2.value]
    expect(new Set(roots2.map((x: number) => x.toPrecision(12))).size).toBe(roots2.length)
    expect(roots2).toHaveLength(1)
  })
  it("nCr/nPr overflow fails fast instead of hanging", () => {
    expect(err("nCr(1e9, 5e8)")).toMatch(/overflow/i)
    expect(err("nPr(1e9, 1e9)")).toMatch(/overflow/i)
  })
  it("slice works on lists as well as strings", () => {
    expect((evaluateExpression('slice(["a", "b", "c", "d"], 1, 3)', {}) as any).value).toEqual(["b", "c"])
    expect((evaluateExpression('slice("hello", 1, 4)', {}) as any).value).toBe("ell")
    expect((evaluateExpression("slice([1 m, 2 m, 3 m], 0, 2)", {}) as any).value).toHaveLength(2)
  })
  it("scatter validates matching lengths", () => {
    expect(err("scatter([1, 2, 3], [4, 5])")).toMatch(/same length/i)
  })
  it("zip requires lists", () => {
    expect(err("zip([1, 2], 3)")).toMatch(/zip needs lists/i)
  })
})
