import { describe, expect, it } from "vitest"
import { typesetLine, typesetInlineMath } from "../lib/notebook/mathml"

const ctx = { decimal: "." as const, variables: new Set<string>(["price", "qty", "g", "vy", "a", "b", "m"]) }
const ml = (line: string, c = ctx) => typesetLine(line, c)?.mathml ?? null

describe("typesetting lines", () => {
  it("fractions stack, powers rise, roots have radicals", () => {
    expect(ml("peak = vy^2 / (2 * g) =>")).toBe(
      '<mi>peak</mi><mo lspace="0.3em" rspace="0.3em">=</mo><mfrac><mrow><msup><mrow><mi>vy</mi></mrow><mrow><mn data-np-k="0">2</mn></mrow></msup></mrow><mrow><mn data-np-k="1">2</mn><mo lspace="0.22em" rspace="0.22em">×</mo><mi>g</mi></mrow></mfrac>',
    )
    expect(ml("sqrt(a^2 + b^2) =>")).toContain("<msqrt>")
    expect(ml("cbrt(27) =>")).toContain('<mroot><mrow><mn data-np-k="0">27</mn></mrow><mn>3</mn></mroot>')
  })

  it("keeps brackets only where math needs them", () => {
    expect(ml("(a + b) * 2")).toBe(
      '<mo>(</mo><mi>a</mi><mo lspace="0.22em" rspace="0.22em">+</mo><mi>b</mi><mo>)</mo><mo lspace="0.22em" rspace="0.22em">×</mo><mn data-np-k="0">2</mn>',
    )
    expect(ml("a - (b - 1)")).toContain('rspace="0.22em">−</mo><mo>(</mo>')
    expect(ml("a * b + 1")).not.toContain("<mo>(</mo>")
    expect(ml("-a^2")).toBe('<mo lspace="0" rspace="0.05em">−</mo><msup><mrow><mi>a</mi></mrow><mrow><mn data-np-k="0">2</mn></mrow></msup>')
  })

  it("writes implicit multiplication and quantities the way people do", () => {
    expect(ml("2a + 3")).toContain('<mn data-np-k="0">2</mn><mo>&#x2062;</mo><mi>a</mi>')
    expect(ml("5 km in miles =>")).toBe(
      '<mn data-np-k="0">5</mn><mspace width="0.2em"/><mi mathvariant="normal" class="np-tunit">km</mi><mtext class="np-tkw">&#x2004;in&#x2004;</mtext><mi mathvariant="normal" class="np-tunit">miles</mi>',
    )
    // A variable named m is a value, not metres
    expect(ml("2 * m")).toContain(">×</mo><mi>m</mi>")
  })

  it("Greek, constants and subscripts", () => {
    expect(ml("theta = 30")).toContain("<mi>θ</mi>")
    expect(ml("2 * pi")).toContain("<mi>π</mi>")
    expect(ml("v0 = 22")).toContain("<msub><mi>v</mi><mn>0</mn></msub>")
    expect(ml("x_1 = 3")).toContain("<msub><mi>x</mi><mi>1</mi></msub>")
  })

  it("functions, definitions, comparisons, matrices, solve", () => {
    expect(ml("f(x) = x^2 + 1")).toMatch(/^<mi>f<\/mi><mo>&#x2061;<\/mo><mo stretchy="false">\(<\/mo><mi>x<\/mi><mo stretchy="false">\)<\/mo><mo lspace="0.3em" rspace="0.3em">=<\/mo>/)
    expect(ml("0.1 + 0.2 == 0.3 =>")).toContain('rspace="0.3em">=</mo>')
    expect(ml("x != 3")).toContain(">≠</mo>")
    expect(ml("A = [[1, 2], [3, 4]]")).toContain("<mtable><mtr><mtd>")
    expect(ml('solve("2x + 3 = 11") =>')).toContain("<mi>solve</mi>")
    expect(ml('solve("2x + 3 = 11") =>')).toContain('rspace="0.3em">=</mo>')
  })

  it("numbers keep their text and position, so they stay draggable", () => {
    const t = typesetLine("price = 12.50", ctx)!
    expect(t.numbers).toEqual([{ start: 8, text: "12.50" }])
    expect(t.mathml).toContain('<mn data-np-k="0">12.50</mn>')
    expect(t.replaces).toBe("price = 12.50".length)
    const c = { decimal: "," as const, variables: new Set<string>() }
    expect(typesetLine("preco = 12,50", c)!.numbers).toEqual([{ start: 8, text: "12,50" }])
  })

  it("leaves lines it can't render faithfully as typed", () => {
    for (const line of ["x += 1", "obj.key", "v[0]", "data | sum", "(1 + 2", "price = "]) expect(ml(line), line).toBeNull()
  })

  it("escapes text so notebook content can't become markup", () => {
    expect(ml('solve("<b>x</b> = 1")')).not.toContain("<b>")
  })
})

describe("second-audit mathml fixes", () => {
  it("typesets unquoted equations inside solve and implicit", () => {
    expect(ml("solve(2x + 3 = 11) =>")).not.toBeNull()
    expect(ml("solve(v = u + a * t, t) =>")).not.toBeNull()
    expect(ml("implicit(x^2 + y^2 = 25, -6, 6) =>") ?? ml("implicit(x^2 + y^2 = 25) =>")).not.toBeNull()
  })
  it("does not split inline math on <=, >=, or !=", () => {
    const le = typesetInlineMath("x <= 5", ctx)
    expect(le).toContain("≤")
    expect(le).not.toContain("=<")
    expect(typesetInlineMath("x >= 0", ctx)).toContain("≥")
    expect(typesetInlineMath("a != b", ctx)).toContain("≠")
    // plain equations still split into left = right
    expect(typesetInlineMath("x = 5", ctx)).toContain("=")
  })
  it("renders norm with double vertical bars", () => {
    const one = ml("norm([3, 4]) =>")
    expect(one).toContain("‖")
    const two = ml("norm([3, 4], 1) =>")
    expect(two).toContain("<msub>")
    expect(two).toContain("‖")
  })
})
