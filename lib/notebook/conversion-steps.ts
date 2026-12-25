import { readBinding, type Bindings } from "../math/bindings"
import { parseExpression, type AstNode, type AstNodeOf } from "../math/parse"
import { divideRational, fromLiteral, integer, rationalBinary, type Rational } from "../math/rational"
import { EXCHANGE_RATES, resolveUnit, unitKey } from "../math/units"
import { overridesVariable } from "../math/unit-reading"
import { formatUnit } from "./format"
import { localizeNumberText } from "./locale"
import { atom, decimal, type Row } from "./work-values"

const isVariable = (node: AstNodeOf<"identifier">, scope: Bindings) =>
  readBinding(scope, node.name) !== undefined && !overridesVariable(node, scope)

type Measure = { value: Rational; unit: string }

// Read only explicit unit factors. A variable called "m" can still be a factor.
function unitText(node: AstNode, scope: Bindings): string | undefined {
  if (node.type === "identifier" && node.unit && !isVariable(node, scope)) return node.name
  if (node.type !== "binary") return
  const left = unitText(node.left, scope)
  if (!left) return
  if (node.op === "^" && node.left.type === "identifier") {
    const exponent = atom(node.right, scope)
    if (exponent?.denominator === 1n) return `${left}^${exponent.numerator}`
  }
  if (node.op !== "*" && node.op !== "/") return
  const right = unitText(node.right, scope)
  if (right) return `${left}${node.op}${/[*/]/.test(right) ? `(${right})` : right}`
}

function measure(node: AstNode, scope: Bindings): Measure | undefined {
  if (node.type === "identifier") {
    if (!isVariable(node, scope)) return
    const v = readBinding(scope, node.name)
    if (
      v &&
      typeof v === "object" &&
      "__custom_type" in v &&
      v.__custom_type === "quantity" &&
      "val" in v &&
      typeof v.val === "number" &&
      "unit" in v &&
      typeof v.unit === "string"
    ) {
      const amount = fromLiteral(String(Math.abs(v.val)))
      if (amount) return { value: v.val < 0 ? { ...amount, numerator: -amount.numerator } : amount, unit: v.unit }
    }
    return
  }
  if (node.type !== "binary") return
  if (node.op === "*") {
    const value = atom(node.left, scope)
    const unit = value && unitText(node.right, scope)
    if (value && unit) return { value, unit }
  }
  if (node.op !== "-" && node.op !== "/") return
  const left = measure(node.left, scope)
  if (!left) return
  const right = measure(node.right, scope)
  if (node.op === "/") {
    const denominator = right?.unit ?? unitText(node.right, scope)
    if (denominator)
      return {
        value: right ? divideRational(left.value, right.value) : left.value,
        unit: `${left.unit}/${/[*/]/.test(denominator) ? `(${denominator})` : denominator}`,
      }
  }
  const from = resolveUnit(left.unit)
  if (node.op === "-" && right && left.unit === right.unit && from?.type === "temperature")
    return { value: rationalBinary("-", left.value, right.value)!, unit: `delta${from.base}` }
}

// Reconstruct a compound scale from the registry's individual factors.
// Reading the already-divided floating factor for km/h would lose 5/18.
function scale(node: AstNode): Rational | undefined {
  if (node.type === "number" && node.value === 1) return integer(1n)
  if (node.type === "identifier") {
    const unit = resolveUnit(node.name)
    if (!unit || unit.type === "currency" || unit.type === "angle") return
    const key = unitKey(node.name)
    if (key === "deltaF") return divideRational(integer(5n), integer(9n))
    if (key === "knot") return divideRational(integer(1852n), integer(3600n))
    if (key === "torr") return divideRational(integer(101325n), integer(760n))
    const factor = fromLiteral(String(unit.factor))
    if (factor && decimal(factor)) return factor
    return
  }
  if (node.type !== "binary" || !["*", "/", "^"].includes(node.op)) return
  const left = scale(node.left)
  const right = node.op === "^" ? atom(node.right, {}) : scale(node.right)
  if (left && right) return rationalBinary(node.op, left, right)
}

function temperature(amount: string, source: string, target: string): Row[] {
  if (source === target) return []
  const offset = localizeNumberText("273.15")
  const rows: Row[] = []
  let celsius = amount
  if (source === "F") {
    celsius = `((${amount} - 32) * 5 / 9)`
    rows.push({ expression: `${celsius} °C`, note: "Subtract 32, then scale by 5/9" })
  } else if (source === "K") {
    celsius = `(${amount} - ${offset})`
    rows.push({ expression: `${celsius} °C`, note: `Subtract ${offset} to get degrees Celsius` })
  }
  if (target === "F") rows.push({ expression: `(${celsius} * 9 / 5 + 32) °F`, note: "Scale by 9/5, then add 32" })
  if (target === "K") rows.push({ expression: `(${celsius} + ${offset}) K`, note: `Add ${offset} to get kelvin` })
  return rows
}

export function conversion(node: AstNodeOf<"convert">, scope: Bindings): Row[] {
  const { expr, unit } = node
  const to = resolveUnit(unit)
  if (!to) return []
  let source = measure(expr, scope)
  if (!source && node.keyword === "in" && to.type === "length" && (expr.type === "number" || expr.type === "unary")) {
    const value = atom(expr, scope)
    if (value) source = { value, unit: "in" }
  }
  if (!source) return []
  const amount = decimal(source.value)
  const from = resolveUnit(source.unit)
  if (!from || !amount) return []
  if (from.type === "temperature" && to.type === "temperature") return temperature(amount, from.base, to.base)
  const difference = from.type === "temperature difference" && to.type === "temperature"
  if (!difference && from.type !== to.type) return []
  const startUnit = unitKey(source.unit) ?? source.unit
  const targetUnit = difference ? `delta${to.base}` : (unitKey(unit) ?? unit)
  if (startUnit === targetUnit) return []
  const start = formatUnit(startUnit),
    target = formatUnit(targetUnit)
  if (from.type === "angle") {
    const turn = new Map([
      ["rad", "(2 * π)"],
      ["deg", "360"],
      ["grad", "400"],
      ["turn", "1"],
    ])
    const a = turn.get(startUnit),
      b = turn.get(targetUnit)
    if (!a || !b) return []
    return [
      {
        expression: `(${amount} / ${a} * ${b}) ${target}`,
        note: "One turn is 360 degrees, 400 gradians or 2π radians",
      },
    ]
  }
  if (from.type === "currency") {
    const a = EXCHANGE_RATES[startUnit.toLowerCase()],
      b = EXCHANGE_RATES[targetUnit.toLowerCase()]
    if (!a || !b) return []
    const dollars = a === 1 ? amount : `${amount} / ${localizeNumberText(String(a))}`
    return [
      {
        expression: `(${b === 1 ? dollars : `${dollars} * ${localizeNumberText(String(b))}`}) ${target}`,
        note: "Use the notebook’s approximate exchange rates relative to USD",
      },
    ]
  }
  const a = scale(parseExpression(startUnit)),
    b = scale(parseExpression(targetUnit))
  if (!a || !b) return []
  const ratio = divideRational(a, b)
  const multiplier = decimal(ratio),
    divisor = decimal(divideRational(b, a))
  const useDivision = divisor && (!multiplier || divisor.length < multiplier.length)
  const factor = useDivision ? divisor : multiplier
  if (!factor) {
    if (String(ratio.numerator).length + String(ratio.denominator).length > 20) return []
    return [
      {
        expression: `(${amount} * ${ratio.numerator} / ${ratio.denominator}) ${target}`,
        note: `${ratio.denominator} ${start} = ${ratio.numerator} ${target}`,
      },
    ]
  }
  return [
    {
      expression: `(${amount} ${useDivision ? "/" : "*"} ${factor}) ${target}`,
      note: useDivision ? `1 ${target} = ${factor} ${start}` : `1 ${start} = ${factor} ${target}`,
    },
  ]
}
