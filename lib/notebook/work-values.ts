import { readBinding, readMetadata, type Bindings } from "../math/bindings"
import type { AstNode } from "../math/parse"
import { fractionEqualsDecimal, fromLiteral, integer, type Rational } from "../math/rational"
import { overridesVariable } from "../math/unit-reading"
import { localizeNumberText } from "./locale"

export type Row = { expression: string; note: string }

// Intermediate rows use "=". Never put a rounded value on one of those rows.
export function decimal(value: Rational): string | undefined {
  const text = String(Number(value.numerator) / Number(value.denominator))
  if (text.length > 14 || text.includes("e")) return
  if (fractionEqualsDecimal([String(value.numerator), String(value.denominator)], text)) return localizeNumberText(text)
}

export function atom(node: AstNode, scope: Bindings): Rational | undefined {
  if (node.type === "number") return fromLiteral(node.literal ?? String(node.value))
  if (node.type === "unary" && node.op === "-") {
    const value = atom(node.expr, scope)
    return value && { ...value, numerator: -value.numerator }
  }
  if (node.type !== "identifier" || overridesVariable(node, scope)) return
  const meta = readMetadata(scope, node.name)
  if (meta?.kind === "fraction") return { numerator: BigInt(meta.fraction[0]), denominator: BigInt(meta.fraction[1]) }
  const value = readBinding(scope, node.name)
  if (!meta && typeof value === "number" && Number.isSafeInteger(value)) return integer(BigInt(value))
}

export const grouped = (text: string) => (text.startsWith("-") ? `(${text})` : text)
