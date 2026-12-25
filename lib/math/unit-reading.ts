import { isNotebookBinding, readBinding, type Bindings } from "./bindings"
import type { AstNode, AstNodeOf } from "./parser"
import { resolveUnit } from "./units"

/**
 * One rule for names that are both a unit and a notebook variable, shared by
 * evaluation, exact arithmetic, typesetting and shown work.
 *
 * - `5 m`: a unit written after a number and a space is a measurement.
 * - `9.81 m/s^2`: a compound whose other names are only units is a unit.
 * - `2m`, `0.5 m v^2`, `2 h/g`: coefficients and formulas keep the variable.
 *
 * Function parameters and solve targets are never read as units.
 */
function writtenAsUnit(node: AstNodeOf<"identifier">, isDefined: (name: string) => boolean): boolean {
  const run = node.run
  if (!run) return false
  // `5 kg m/s^2`: a unit that completes a force, energy… started by a certain unit.
  const { before } = run
  if (
    before?.names.some((name) => !isDefined(name)) &&
    NAMED_COMPOUNDS.has(resolveUnit(`${before.text}*${run.text}`)?.type ?? "")
  )
    return true
  if (run.names.length > 1) {
    if (run.names.some((name) => !isDefined(name))) return true
    // Every name is also a variable. `10 m/s` is a speed; `2 h/g` measures nothing.
    return run.spaced && !run.factor && NAMED_COMPOUNDS.has(resolveUnit(run.text)?.type ?? "")
  }
  return run.spaced && !run.factor
}

// Speed, acceleration, area, volume, density, force, energy, power, pressure, stiffness.
const NAMED_COMPOUNDS = new Set(
  ["m/s", "m/s^2", "m^2", "m^3", "kg/m^3", "N", "J", "W", "Pa", "N/m", "g/mol", "J/(kg*K)"].map(
    (unit) => resolveUnit(unit)!.type,
  ),
)

/** Does this name mean its unit even though the notebook defines a variable with that name? */
export function overridesVariable(node: AstNode, scope: Bindings | undefined): boolean {
  return (
    node.type === "identifier" &&
    !!node.run &&
    isNotebookBinding(scope, node.name) &&
    writtenAsUnit(node, (name) => readBinding(scope, name) !== undefined)
  )
}

/** The same rule for typesetting, which knows only which names are defined. */
export function drawnAsUnit(node: AstNode, defined: ReadonlySet<string>): boolean {
  return node.type === "identifier" && writtenAsUnit(node, (name) => defined.has(name))
}

function visit(node: AstNode, see: (node: AstNode) => void) {
  see(node)
  for (const value of Object.values(node))
    for (const child of Array.isArray(value) ? value : [value])
      if (child && typeof child === "object" && "type" in child) visit(child as AstNode, see)
}

/** Source offsets of names that mean units here, for text substitution. */
export function unitNameOffsets(ast: AstNode, scope: Bindings): Set<number> {
  const offsets = new Set<number>()
  visit(ast, (node) => {
    if (node.type === "identifier" && node.at !== undefined && overridesVariable(node, scope)) offsets.add(node.at)
  })
  return offsets
}

const isQuantity = (value: unknown) =>
  !!value && typeof value === "object" && "__custom_type" in value && value.__custom_type === "quantity"

/** `5 m`, and nothing else around it. */
function bareMeasurement(ast: AstNode): AstNodeOf<"identifier"> | undefined {
  const node = ast.type === "unary" ? ast.expr : ast
  if (node.type === "binary" && node.op === "*" && node.left.type === "number" && node.right.type === "identifier")
    return node.right
}

/** Say which reading was used when both were plausible. */
export function unitReadingNotice(ast: AstNode, scope: Bindings): string | undefined {
  const bare = bareMeasurement(ast)
  let notice: string | undefined
  visit(ast, (node) => {
    if (notice || node.type !== "identifier" || node.run?.names.length !== 1) return
    const { name } = node
    const value = readBinding(scope, name)
    if (value === undefined || !isNotebookBinding(scope, name)) return
    if (overridesVariable(node, scope)) {
      // `d = 5 m` beside a mass `m = 70 kg` can only be a length.
      if (node === bare && isQuantity(value)) return
      notice = `${name} is the unit here. For your variable, write *${name}`
    } else if (node === bare && !node.run.spaced && isQuantity(value)) {
      notice = `${name} is your variable here. For the unit, add a space before ${name}`
    }
  })
  return notice
}
