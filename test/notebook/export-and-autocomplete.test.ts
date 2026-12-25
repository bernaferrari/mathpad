import { hueStyle } from "../../lib/notebook/symbol-hue"
import { describe, expect, it } from "vitest"
import { evaluateExpression } from "@/lib/calculator"
import { backupNotebook } from "@/lib/notebook/backup"
import { notebookToMarkdown } from "@/lib/notebook/export"
import { formatAnswer } from "@/lib/notebook/format"
import { lineToLatex, notebookToLatex } from "@/lib/notebook/latex"
import { lineKind, type LineOutcome } from "@/lib/notebook/lines"
import { DEMOS } from "@/components/landing/demos"
import { definedNameSpan, typesetLine } from "@/lib/notebook/mathml"
import { isNotebook } from "@/lib/notebook/storage"
import { CATALOG, userSuggestions } from "@/lib/notebook/suggestions"

describe("LaTeX and Markdown notebook export", () => {
  it("converts a single math line with evaluated answer to LaTeX", () => {
    const outcome: LineOutcome = {
      line: 0,
      kind: "math",
      result: { type: "number", value: 9 },
    }
    expect(lineToLatex("sqrt(81) =>", outcome)).toBe("\\sqrt{81} = 9")
    expect(lineToLatex("r = 5")).toBe("r = 5")
  })

  it("exports a standalone compilable LaTeX document", () => {
    const text = [
      "# Projectile motion",
      "## Initial state",
      "// Launch speed at 100% power & 38 deg.",
      "v0 = 24",
      "peak = v0^2 / 2 =>",
    ].join("\n")
    const outcomes: LineOutcome[] = [
      { line: 0, kind: "heading" },
      { line: 1, kind: "subheading" },
      { line: 2, kind: "note" },
      { line: 3, kind: "math" },
      { line: 4, kind: "math", result: { type: "number", value: 288 } },
    ]
    const tex = notebookToLatex("Projectile motion", text, outcomes)
    expect(tex).toContain("\\documentclass[11pt]{article}")
    expect(tex).toContain("\\section*{Projectile motion}")
    expect(tex).toContain("\\subsection*{Initial state}")
    expect(tex).toContain("Launch speed at 100\\% power \\& 38 deg.")
    expect(tex).toContain("\\begin{align*}")
    expect(tex).toContain("\\mathrm{peak} &= \\frac{v_{0}^{2}}{2} = 288")
    expect(tex).toContain("\\end{document}")
  })

  it("exports clean Markdown with $$ math blocks and preserved Mermaid fences", () => {
    const text = [
      "# Budget",
      "Monthly breakdown",
      "total = 1200 + 300 =>",
      "```mermaid",
      "pie",
      '  "Rent" : 1200',
      "```",
    ].join("\n")
    const outcomes: LineOutcome[] = [
      { line: 0, kind: "heading" },
      { line: 1, kind: "note" },
      { line: 2, kind: "math", result: { type: "number", value: 1500 } },
      { line: 3, kind: "note" },
      { line: 4, kind: "note" },
      { line: 5, kind: "note" },
      { line: 6, kind: "note" },
    ]
    const md = notebookToMarkdown(text, outcomes)
    expect(md).toContain("# Budget")
    expect(md).toContain("Monthly breakdown")
    expect(md).toContain("$$\\mathrm{total} = 1200 + 300 = 1500$$")
    expect(md).toContain("```mermaid\npie")
  })
})

describe("Visual math autocomplete metadata", () => {
  it("provides mathematical glyphs and categories for catalog items", () => {
    const sqrt = CATALOG.find((c) => c.label === "sqrt")
    const integrate = CATALOG.find((c) => c.label === "integrate")
    const pi = CATALOG.find((c) => c.label === "pi")
    expect(sqrt?.glyph).toBe("√x")
    expect(sqrt?.category).toBe("Roots")
    expect(integrate?.glyph).toBe("∫")
    expect(integrate?.category).toBe("Calculus")
    expect(pi?.glyph).toBe("π")
    expect(CATALOG.every((c) => Boolean(c.glyph) && Boolean(c.category))).toBe(true)
  })

  it("annotates user variables and functions with glyphs and categories", () => {
    const items = userSuggestions({ radius: 5 }, { area: { name: "area", params: ["r"], body: "pi * r^2" } })
    expect(items.find((i) => i.label === "radius")?.category).toBe("Variable")
    expect(items.find((i) => i.label === "area")?.category).toBe("Function")
  })
})

describe("MathML symbol ink styling", () => {
  it("marks defined variables, functions, and source spans when styleSymbols is enabled", () => {
    const line = typesetLine("y = f(x) + 5 km", {
      decimal: ".",
      variables: new Set(["x", "y"]),
      functions: new Set(["f"]),
      styleSymbols: true,
    })
    // Only the name being defined wears the definition accent; uses stay ink.
    expect(line?.mathml).toContain(
      `<mi class="np-var np-def" data-np-name="y" style="${hueStyle("y")}" data-np-src="0:1">y</mi>`,
    )
    expect(line?.mathml).toContain(
      `<mi class="np-fn" data-np-name="f" style="${hueStyle("f")}" data-np-src="4:5">f</mi>`,
    )
    expect(line?.mathml).toContain(
      `<mi class="np-var" data-np-name="x" style="${hueStyle("x")}" data-np-src="6:7">x</mi>`,
    )
    expect(line?.mathml).toContain('class="np-tunit" data-np-src="13:15">km</mi>')

    const frac = typesetLine("each = slices / friends =>", {
      decimal: ".",
      variables: new Set(["each", "slices", "friends"]),
      styleSymbols: true,
    })
    expect(frac?.mathml).toContain('data-np-src="0:4">each</mi>')
    expect(frac?.mathml).toContain('<mfrac data-np-src="14:15">')
    expect(frac?.mathml).toContain('data-np-src="7:13">slices</mi>')
    expect(frac?.mathml).toContain('data-np-src="16:23">friends</mi>')
  })

  it("marks a function's name as its definition, not its parameters or uses", () => {
    const ctx = { decimal: "." as const, variables: new Set<string>(), functions: new Set(["f"]), styleSymbols: true }
    const def = typesetLine("f(x) = x^2 + 1", ctx)
    expect(def?.mathml).toContain('<mi class="np-fn np-def" data-np-name="f"')
    expect(def?.mathml).toContain('<mi class="np-var" data-np-name="x"')
    expect(typesetLine("f(3) + 1", ctx)?.mathml).not.toContain("np-def")
  })

  it("finds where a line's defined name sits in raw source", () => {
    expect(definedNameSpan("  speed = 95 km/h")).toEqual([2, 7])
    expect(definedNameSpan("area(w, h) = w * h")).toEqual([0, 4])
    expect(definedNameSpan("solve(f(x) = 0)")).toBeNull()
    expect(definedNameSpan("a == b")).toBeNull()
    expect(definedNameSpan("distance / speed")).toBeNull()
  })
})

describe("Notebook folder metadata validation", () => {
  it("accepts notebooks with or without an optional folder and preserves it in backups", () => {
    const base = {
      id: "nb-1",
      title: "Kinematics",
      text: "v = 10",
      updatedAt: "2026-01-01T00:00:00.000Z",
      decimal: "." as const,
    }
    expect(isNotebook(base)).toBe(true)
    expect(isNotebook({ ...base, folder: "Physics 101" })).toBe(true)
    expect(isNotebook({ ...base, folder: 123 })).toBe(false)

    expect(backupNotebook({ ...base, folder: "  Physics 101  " })?.folder).toBe("Physics 101")
    expect(backupNotebook(base)?.folder).toBeUndefined()
  })
})

describe("Landing LiveDemo preview numbers match engine output", () => {
  it("matches Physics and Lab stats preview values", () => {
    const scope: Record<string, unknown> = { v0: 24, theta: evaluateExpression("38 deg", {}).value, g: 9.81 }
    const flight = evaluateExpression("2 * v0 * sin(theta) / g", scope)
    scope.flight = flight.value
    const range = evaluateExpression("v0 * cos(theta) * flight", scope)
    const peak = evaluateExpression("(v0 * sin(theta))^2 / (2 * g)", scope)
    expect(formatAnswer("flight = 2 * v0 * sin(theta) / g", flight)).toBe("3.0124")
    expect(formatAnswer("range = v0 * cos(theta) * flight", range)).toBe("56.9715")
    expect(formatAnswer("peak = (v0 * sin(theta))^2 / (2 * g)", peak)).toBe("11.1278")

    const trials = [9.78, 9.84, 9.81, 9.79, 9.83]
    const avg = evaluateExpression("mean(trials)", { trials })
    const spread = evaluateExpression("stdevs(trials)", { trials })
    expect(formatAnswer("avg = mean(trials)", avg)).toBe("9.81")
    expect(formatAnswer("spread = stdevs(trials)", spread)).toBe("0.0255")
  })

  it("matches the ball toss fixture's authored answers, from the fixture itself", () => {
    const ball = DEMOS.find((d) => d.id === "ball")!
    const lines = ball.source.split("\n")
    // Evaluate the fixture's own lines in order — no second copy of the math.
    const rhs = (line: string) => line.replace(/^\s*[A-Za-z_]\w*\s*=\s*/, "").replace(/\s*=>.*$/, "")
    const v = evaluateExpression(rhs(lines[3]), {}).value as number
    const body = lines[4].replace(/^\s*h\(t\)\s*=\s*/, "")
    const h = (t: number) => evaluateExpression(body, { v, t }).value as number
    const land = evaluateExpression(rhs(lines[5]), { v })
    expect(formatAnswer(lines[5].replace(/\s*=>.*$/, ""), land)).toBe(ball.answers[5])
    const peakTime = evaluateExpression("v / 9.8", { v }).value as number
    expect(formatAnswer(lines[6].replace(/\s*=>.*$/, ""), { ...land, value: h(peakTime) })).toBe(ball.answers[6])
    // The ball lands where the plotted curve meets the ground.
    expect(Math.abs(h(land.value as number))).toBeLessThan(1e-9)
    // The instruction stays a plain note: no decoy number inputs above the real speed.
    expect(lineKind(lines[1])).toBe("note")
  })
})

describe("Bullet notes and ${var} note recognition", () => {
  it("treats bulleted prose and ${var} sentences as notes while keeping math intact", () => {
    expect(lineKind("- Measured mass is ${mass}.")).toBe("note")
    expect(lineKind("* Summary: average is ${avg}.")).toBe("note")
    expect(lineKind("Measured gravity averaged ${avg}.")).toBe("note")
    expect(lineKind("- x")).toBe("math")
    expect(lineKind("- 5")).toBe("math")
    expect(lineKind("5 km in miles =>")).toBe("math")
  })
})
