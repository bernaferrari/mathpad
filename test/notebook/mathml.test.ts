import { describe, expect, it } from "vitest"
import { typesetLine, typesetInlineMath, type TypesetContext } from "../../lib/notebook/mathml"

const ctx = { decimal: "." as const, variables: new Set<string>(["price", "qty", "g", "vy", "a", "b", "m"]) }
const ml = (line: string, c: TypesetContext = ctx) => typesetLine(line, c)?.mathml ?? null

describe("typesetting lines", () => {
  it("fractions stack, powers rise, roots have radicals", () => {
    expect(ml("peak = vy^2 / (2 * g) =>")).toBe(
      '<mi>peak</mi><mo lspace="0.3em" rspace="0.3em">=</mo><mfrac><mrow><msup><mrow><mi>vy</mi></mrow><mrow><mn data-np-k="0">2</mn></mrow></msup></mrow><mrow><mn data-np-k="1">2</mn><mo lspace="0.22em" rspace="0.22em">×</mo><mi>g</mi></mrow></mfrac>',
    )
    expect(ml("sqrt(a^2 + b^2) =>")).toContain("<msqrt>")
    expect(ml("cbrt(27) =>")).toContain('<mroot><mrow><mn data-np-k="0">27</mn></mrow><mn>3</mn></mroot>')
  })

  it("keeps short phone divisions inline and preserves complex grouping in every layout", () => {
    const compact = { ...ctx, fractionLayout: "compact" } satisfies TypesetContext
    const inline = { ...ctx, fractionLayout: "inline" } satisfies TypesetContext
    expect(ml("1/4", compact)).toContain('class="np-inline-division"')
    expect(ml("a/(b+2)", compact)).toContain("<mfrac>")
    expect(ml("a/(b+2)", inline)).toContain(">/</mo><mo>(</mo>")
    expect(ml("a/(b/2)", inline)).not.toContain("<mfrac>")
    expect(ml("1/4")).toContain("<mfrac>")
  })

  it("keeps brackets only where math needs them", () => {
    expect(ml("(a + b) * 2")).toBe(
      '<mo>(</mo><mi>a</mi><mo lspace="0.22em" rspace="0.22em">+</mo><mi>b</mi><mo>)</mo><mo lspace="0.22em" rspace="0.22em">×</mo><mn data-np-k="0">2</mn>',
    )
    expect(ml("a - (b - 1)")).toContain('rspace="0.22em">−</mo><mo>(</mo>')
    expect(ml("a * b + 1")).not.toContain("<mo>(</mo>")
    expect(ml("-a^2")).toBe(
      '<mo lspace="0" rspace="0.05em">−</mo><msup><mrow><mi>a</mi></mrow><mrow><mn data-np-k="0">2</mn></mrow></msup>',
    )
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
    expect(ml("f(x) = x^2 + 1")).toMatch(
      /^<mi>f<\/mi><mo>&#x2061;<\/mo><mo stretchy="false">\(<\/mo><mi>x<\/mi><mo stretchy="false">\)<\/mo><mo lspace="0.3em" rspace="0.3em">=<\/mo>/,
    )
    expect(ml("0.1 + 0.2 == 0.3 =>")).toContain('rspace="0.3em">=</mo>')
    expect(ml("x != 3")).toContain(">≠</mo>")
    expect(ml("A = [[1, 2], [3, 4]]")).toContain('<mtable class="np-matrix"><mtr><mtd>')
    expect(ml("A = [1, 2; 3, 4]")).toContain('<mtable class="np-matrix"><mtr><mtd>')
    expect(ml('solve("2x + 3 = 11") =>')).toContain("<mi>solve</mi>")
    expect(ml('solve("2x + 3 = 11") =>')).toContain('rspace="0.3em">=</mo>')
  })

  it("exact literal spans: grouping underscores, leading dot, duplicates, currency", () => {
    const ed = { ...ctx, styleSymbols: true }
    // Grouped digits keep their exact spelling and offsets — draggable as written.
    expect(typesetLine("1_000/2 =>", ed)!.numbers).toEqual([
      { start: 0, text: "1_000" },
      { start: 6, text: "2" },
    ])
    expect(typesetLine("1_000/2 =>", ed)!.mathml).toContain('<mn data-np-k="0">1_000</mn>')
    expect(typesetLine("sqrt(10_000) =>", ed)!.numbers).toEqual([{ start: 5, text: "10_000" }])
    // A leading-dot literal is one number with its exact spelling.
    expect(typesetLine(".5 + .25 =>", ed)!.numbers).toEqual([
      { start: 0, text: ".5" },
      { start: 5, text: ".25" },
    ])
    // Duplicate literals are distinct nodes at their own positions.
    expect(typesetLine("x = 2 + 2 =>", ed)!.numbers).toEqual([
      { start: 4, text: "2" },
      { start: 8, text: "2" },
    ])
    // Currency amounts are real source numbers too.
    expect(typesetLine("$5 + $2 =>", ed)!.numbers).toEqual([
      { start: 1, text: "5" },
      { start: 6, text: "2" },
    ])
  })

  it("comma-mode grouped decimals keep their exact spelling", () => {
    const c = { decimal: "," as const, variables: new Set<string>(), styleSymbols: true }
    expect(typesetLine("preco = 1_000,50 =>", c)!.numbers).toEqual([{ start: 8, text: "1_000,50" }])
    expect(typesetLine("preco = 1_000,50 =>", c)!.mathml).toContain('<mn data-np-k="0">1_000,50</mn>')
  })

  it("synthetic and non-literal digits carry no editing handle", () => {
    const ed = { ...ctx, styleSymbols: true }
    // The typed exponent is draggable; the Unicode ² synthesized power is not.
    const t = typesetLine("x^2 + y² =>", ed)!
    expect(t.numbers).toEqual([{ start: 2, text: "2" }])
    expect(t.mathml).toContain("<mn>2</mn>")
    // Digits inside quoted strings and identifier subscripts are not numbers.
    expect(typesetLine('solve("x = 2", "x") =>', ed)!.numbers).toEqual([])
    const sub = typesetLine("x2 = 5 =>", ed)!
    expect(sub.numbers).toEqual([{ start: 5, text: "5" }])
    expect(sub.mathml).not.toContain('<mn data-np-k="1">')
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
    for (const line of ["x += 1", "obj.key", "v[0]", "data | sum", "(1 + 2"]) expect(ml(line), line).toBeNull()
  })

  it("keeps a line drawn while its answer arrow is half typed", () => {
    // `price =` and `(2x+4)/(x-3) =` are on their way to `=>`: no drop to raw source.
    expect(ml("price = ")).toContain('class="np-pending-eq"')
    expect(ml("(2*x+4)/(x-3) =")).toContain("<mfrac")
    expect(ml("a == ")).toBeNull()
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

describe("typed grouping and inline division in the editor", () => {
  const editorCtx = { decimal: "." as const, variables: new Set<string>(["price", "x", "a"]), styleSymbols: true }
  const eml = (line: string, c = editorCtx) => typesetLine(line, c)?.mathml ?? null

  it("14.50/55/2 is one fraction with an inline mapped division on top", () => {
    const out = eml("price = 14.50/55/2")!
    expect(out.match(/<mfrac/g)?.length).toBe(1)
    expect(out).toContain("÷")
    // The inline ÷ is the first slash (offset 13); the bar is the second (16).
    expect(out).toContain('<mo lspace="0.22em" rspace="0.22em" data-np-src="13:14">÷</mo>')
    expect(out).toContain('<mfrac data-np-src="16:17">')
    // numerator holds 14.50 ÷ 55, denominator the plain 2
    const [, num, den] = out.match(/<mfrac[^>]*><mrow>(.*?)<\/mrow><mrow>(.*?)<\/mrow><\/mfrac>/s) ?? []
    expect(num).toContain("14.50")
    expect(num).toContain("÷")
    expect(num).toContain("55")
    expect(den.trim()).toBe('<mn data-np-k="2">2</mn>')
  })

  it("14.50/(55/2) keeps both typed parentheses at their exact source indices", () => {
    const line = "price = 14.50/(55/2)"
    const out = eml(line)!
    expect(out.match(/<mfrac/g)?.length).toBe(1)
    const open = line.indexOf("(")
    const close = line.indexOf(")")
    // A whole denominator's brackets keep their source anchors but are not drawn.
    expect(out).toContain(
      `<mo fence="true" form="prefix" symmetric="false" class="np-quiet-fence" data-np-src="${open}:${open + 1}">(</mo>`,
    )
    expect(out).toContain(
      `<mo fence="true" form="postfix" symmetric="false" class="np-quiet-fence" data-np-src="${close}:${close + 1}">)</mo>`,
    )
    // The group is the denominator — the numerator is the bare 14.50.
    const [, num, den] = out.match(/<mfrac[^>]*><mrow>(.*?)<\/mrow><mrow>(.*?)<\/mrow><\/mfrac>/s) ?? []
    expect(num.trim()).toBe('<mn data-np-k="0">14.50</mn>')
    expect(den).toContain('class="np-group"')
    expect(den).toContain("÷")
  })

  it("((x)) renders both pairs nested inside-out", () => {
    const out = eml("x = ((x))")!
    expect(out.match(/class="np-group"/g)?.length).toBe(2)
    expect(out).toContain('data-np-src="4:5">(</mo>')
    expect(out).toContain('data-np-src="5:6">(</mo>')
    expect(out).toContain('data-np-src="7:8">)</mo>')
    expect(out).toContain('data-np-src="8:9">)</mo>')
  })

  it("sqrt((x)) keeps the radical and the true inner group", () => {
    const out = eml("x = sqrt((x))")!
    expect(out).toContain("<msqrt")
    expect(out.match(/class="np-group"/g)?.length).toBe(1)
    expect(out).toContain('data-np-src="9:10">(</mo>')
  })

  it("comma decimals keep their literal text inside groups", () => {
    const c = { decimal: "," as const, variables: new Set<string>(["preco"]), styleSymbols: true }
    const out = typesetLine("preco = 12,5/(2,5 * 2)", c)!.mathml
    expect(out).toContain("12,5")
    expect(out).toContain("2,5")
    expect(out).toContain('class="np-group"')
  })

  it("repeated tokens each map to their own source span", () => {
    const line = "x = (a + a) * (a + a)"
    const out = eml(line)!
    const spans = [
      ...out.matchAll(/<mi class="np-var" data-np-name="a" style="--np-h:\d+" data-np-src="(\d+):(\d+)">a<\/mi>/g),
    ].map((m) => m[1])
    expect(spans).toEqual(["5", "9", "15", "19"])
  })

  it("2*(3+4) shows exactly one pair of fences", () => {
    const out = eml("x = 2*(3+4)")!
    expect(out.match(/<mo[ >][^>]*>\(<\/mo>/g)?.length ?? 0).toBeLessThanOrEqual(1)
    expect((out.match(/fence="true" form="prefix"/g) ?? []).length).toBe(1)
    expect((out.match(/fence="true" form="postfix"/g) ?? []).length).toBe(1)
    expect(out).not.toContain("<mo>(</mo>")
  })

  it("grouping brackets typed in prose math keep precedence rendering outside the editor", () => {
    // Without styleSymbols there is no group metadata — brackets stay precedence-driven.
    const plain = typesetLine("x = 2*(3+4)", { decimal: "." as const, variables: new Set<string>(["x"]) })!.mathml
    expect(plain).not.toContain("np-group")
    expect(plain).toContain("<mo>(</mo>")
  })
})

describe("nested roots and series structure", () => {
  const editorCtx = {
    styleSymbols: true,
    decimal: "." as const,
    variables: new Set<string>(),
    functions: new Set<string>(),
  }
  it("a written sqrt covers its whole call as one span; the radicand is inside", () => {
    const t = typesetLine("sqrt(9) + 1", editorCtx)!
    expect(t.mathml).toContain("msqrt")
    // The whole call `sqrt(9)` — offsets 0..7 — is the radical's own span.
    expect(t.mathml).toMatch(/<msqrt data-np-src="0:7">/)
    // The radicand is wrapped in a measurable mrow; the digit keeps its own span.
    expect(t.mathml).toContain("<mrow><mn data-np-k=")
  })
  it("series markup wraps limits and body with one mapped np-series row", () => {
    const t = typesetLine("sum(i/2 + 1, i, 1, 4)", editorCtx)!
    expect(t.mathml).toContain('class="np-series"')
    expect(t.mathml).toContain("munderover")
    expect(t.mathml).toContain("∑")
    expect(t.mathml).toMatch(/np-series" data-np-src="0:21"/)
    // Multiplication-level precedence: additive bodies are parenthesized.
    expect(t.mathml).toContain("<mo>(</mo>")
  })
  it("an authored grouped summand is not double-wrapped", () => {
    const t = typesetLine("sum((i + 1), i, 1, 4)", editorCtx)!
    // The authored group fences exist exactly once around the summand.
    const opens = t.mathml.match(/<mo fence="true" form="prefix"/g) ?? []
    expect(opens.length).toBe(1)
    expect(t.mathml).not.toContain("<mo>(</mo>")
  })
  it("a single-argument sum(list) stays an ordinary call", () => {
    const t = typesetLine("sum(xs)", { ...editorCtx, variables: new Set(["xs"]) })!
    expect(t.mathml).not.toContain("np-series")
    expect(t.mathml).not.toContain("munderover")
  })
  it("a defined index variable without body mention stays generic", () => {
    // `i` defined but the body never mentions it: no sigma shape.
    const t = typesetLine("sum(2, i, 1, 4)", { ...editorCtx, variables: new Set(["i"]) })
    expect(t?.mathml ?? "").not.toContain("np-series")
    // …but the same call with the body using i is a series even then.
    const u = typesetLine("sum(i, i, 1, 4)", { ...editorCtx, variables: new Set(["i"]) })
    expect(u?.mathml).toContain("np-series")
  })
  it("a custom sum function never takes the sigma shape", () => {
    const t = typesetLine("sum(i, i, 1, 4)", { ...editorCtx, functions: new Set(["sum"]) })
    expect(t?.mathml ?? "").not.toContain("np-series")
  })
  it("nthroot spans the whole written call; cbrt keeps its synthetic index", () => {
    const t = typesetLine("nthroot(27, 3)", editorCtx)!
    expect(t.mathml).toMatch(/<mroot data-np-src="0:14">/)
    const c = typesetLine("cbrt(8)", editorCtx)!
    expect(c.mathml).toContain("mroot")
    expect(c.mathml).toContain("<mn>3</mn>")
  })
  it("nested explicit calls keep exact offsets with a left-hand side", () => {
    const t = typesetLine("x = sqrt(sum(i, i, 1, 4) + 1)", editorCtx)!
    expect(t.mathml).toContain('class="np-series"')
    expect(t.mathml).toMatch(/np-series" data-np-src="9:24"/)
  })
})

describe("unicode and shorthand roots never steal later names", () => {
  const editorCtx = {
    styleSymbols: true,
    decimal: "." as const,
    variables: new Set<string>(),
    functions: new Set<string>(),
  }
  it("both x identifiers in √x + sqrt(x) map their own exact spans", () => {
    const t = typesetLine("√x + sqrt(x)", editorCtx)!
    // First x at index 1, second x at index 10.
    expect(t.mathml).toContain('data-np-src="1:2"')
    expect(t.mathml).toContain('data-np-src="10:11"')
    expect(t.mathml).toMatch(/<msqrt data-np-src="5:12">/)
  })
  it("shorthand sqrt x has no whole-call span", () => {
    const t = typesetLine("sqrt x", editorCtx)!
    expect(t.mathml).toContain("msqrt")
    expect(t.mathml).not.toMatch(/<msqrt data-np-src="0:6">/)
    expect(t.mathml).not.toMatch(/<msqrt data-np-src="0:4">/)
  })
})

describe("units, currency and implicit products read like paper", () => {
  const paper = { decimal: "." as const, variables: new Set<string>(["g", "v", "price", "theta"]), styleSymbols: true }
  const ml = (line: string) => typesetLine(line, paper)?.mathml ?? null
  const eml = ml
  it("keeps a compound unit on the line after its number", () => {
    const out = ml("g = 9.81 m/s^2")!
    expect(out).not.toContain("<mfrac")
    expect(out).not.toContain("×")
    expect(out).toContain("<msup")
  })
  it("writes a rate without a multiplication sign", () => {
    expect(ml("v = 20 m/s")).not.toContain("×")
  })
  it("puts a typed dollar sign before the amount", () => {
    const out = ml("price = $12.50")!
    expect(out.indexOf("$")).toBeLessThan(out.indexOf("12.50"))
  })
  it("draws no × where none was typed", () => {
    expect(eml("t = 2 v sin(theta) / g")).not.toContain("×")
    expect(eml("t = 2 * v")).toContain("×")
  })
  it("reads a pasted Greek letter as its name", () => {
    expect(ml("θ = 35 deg")).toContain("θ")
  })
})

describe("symbol identity and notes", () => {
  const ctx = { decimal: "." as const, variables: new Set<string>(["v", "theta"]), styleSymbols: true }
  it("gives a symbol the same hue at its definition and its uses", () => {
    const def = typesetLine("v = 20 m/s", ctx)!.mathml
    const use = typesetLine("t = 2 v", ctx)!.mathml
    const hue = def.match(/data-np-name="v" style="(--np-h:\d+)"/)?.[1]
    expect(hue).toBeTruthy()
    expect(use).toContain(`data-np-name="v" style="${hue}"`)
  })
  it("defines theta when the glyph is typed", () => {
    expect(typesetLine("θ = 35 deg", ctx)!.mathml).toContain('data-np-name="theta"')
  })
  it("chips a function's parameters in its body", () => {
    expect(typesetLine("f(x) = sqrt(2x + 4)", ctx)!.mathml).toContain('data-np-name="x"')
  })
  it("keeps a definition's comment on the page", () => {
    expect(typesetLine("v = 20 m/s // launch speed", ctx)!.mathml).toContain(
      '<mtext class="np-line-note">launch speed</mtext>',
    )
  })
})
