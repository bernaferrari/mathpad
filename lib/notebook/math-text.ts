import { mapCode } from "../math/source"
import { greekify } from "./greek"

/** Typeset operators the way they're written on paper. */
export function prettyMath(expr: string): string {
  return mapCode(greekify(expr), (code) =>
    code
      .replace(/\s*(\*\*|\*)\s*/g, (_, op) => (op === "**" ? "^" : " × "))
      .replace(/(?<![/])\s*\/\s*(?![/])/g, " ÷ ")
      .replace(/\s*([+-])\s*(?=\S)/g, (m, op, offset, s) => {
        // Keep unary minus tight: "-3", "(−x", "^-2"
        const before = s.slice(0, offset).trimEnd()
        if (m === op && /\d[eE]$/.test(before)) return op
        const afterOperator = /[([,^=<>×÷+-]$/.test(before) || /\s%$|\bmod$/i.test(before)
        if (op === "-" && (!before || afterOperator)) return m.trimEnd()
        return ` ${op} `
      })
      .replace(/(?<![eE])-/g, "−")
      .replace(/\s{2,}/g, " "),
  ).trim()
}
