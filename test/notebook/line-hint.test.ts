import { describe, expect, it } from "vitest"
import { lineHint, silentLines } from "../../lib/notebook/line-hint"

describe("lines that calculate but never answer", () => {
  it.each([
    ["2 + 2", "Show answer", "2 + 2 =>"],
    ["2 + 2 =", "Show answer", "2 + 2 =>"],
    ["total = 3 * 4 =", "Show answer", "total = 3 * 4 =>"],
    ["sqrt(16)", "Show answer", "sqrt(16) =>"],
    ["x + 1 = 5", "Solve", "x + 1 = 5 =>"],
  ])("%s", (text, label, after) => {
    const hint = lineHint(text)
    if (hint?.kind !== "ask") throw new Error("no hint")
    expect(hint.label).toBe(label)
    expect(text.slice(0, hint.from) + " =>" + text.slice(hint.to)).toBe(after)
  })

  it.each([
    "",
    "x",
    "x =",
    "x = 5",
    "f(x) = x^2",
    "f(x) = x^2 =",
    "2 +",
    "// 2 + 2",
    "# 2 + 2",
    "2 + 2 =>",
    "a plain note",
  ])("stays quiet on %j", (text) => expect(lineHint(text)).toBeNull())

  it("skips diagrams and function bodies", () => {
    expect([...silentLines(["f(x) =", "x + 2", "end", "2 + 2"])]).toEqual([0, 1, 2])
    expect(silentLines(["```mermaid", "a + b", "```", "2 + 2"]).has(3)).toBe(false)
  })
})
