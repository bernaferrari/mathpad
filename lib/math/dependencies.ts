import { parseExpression, type CustomFunctionDefinition } from "./evaluator"
import { ownMetadata } from "./bindings"
import type { ScalarMetadata } from "./numeric-recipe"
import { sameExactValue } from "./exact-value"
import { builtinCallName, type AstNode } from "./parser"

/** Exact binding identities for a supported expression, including missing names. */
export interface DependencyStamp {
  variables: [name: string, value: unknown, exact?: ScalarMetadata][]
  functions: [name: string, value: CustomFunctionDefinition | undefined][]
}
type Variables = Record<string, unknown>
type Functions = Record<string, CustomFunctionDefinition>
const MAX_BINDINGS = 512
const MAX_NODES = 10_000
const DYNAMIC_NAMES = new Set([
  "now",
  "today",
  "yesterday",
  "tomorrow",
  "solve",
  "linsolve",
  "deriv",
  "diff",
  "integrate",
  "limit",
  "taylor",
  "grad",
  "simplify",
  "expand",
  "factor",
  "plot",
  "parametric",
  "polar",
  "implicit",
])

/**
 * Use the evaluator's parser, including implicit multiplication and units. Unknown
 * syntax, opaque invocations and solvers intentionally opt out of reuse; guessing
 * their dependencies could leave an old answer on the page.
 */
export function captureDependencies(
  source: string,
  variables: Variables,
  functions: Functions,
): DependencyStamp | null {
  if (/^(?:\d+\s+days?\s+(?:from\s+now|ago)|days\s+until\s+.+)$/i.test(source.trim())) return null
  const variableReads = new Map<string, unknown>()
  const functionReads = new Map<string, CustomFunctionDefinition | undefined>()
  const visited = new Set<string>()
  let nodes = 0
  const bound = () => {
    if (variableReads.size + functionReads.size > MAX_BINDINGS || ++nodes > MAX_NODES)
      throw new Error("Dependencies too large")
  }
  const readVariable = (name: string, locals: ReadonlySet<string>) => {
    if (locals.has(name)) return
    const value = Object.hasOwn(variables, name) ? variables[name] : undefined
    if (typeof value === "function") throw new Error("Opaque callable")
    variableReads.set(name, value)
    if (value && typeof value === "object" && "__customFn" in value && typeof value.__customFn === "string")
      readFunction(value.__customFn, locals)
    bound()
  }
  const readFunction = (name: string, locals: ReadonlySet<string>) => {
    const key = name.toLowerCase()
    if (DYNAMIC_NAMES.has(builtinCallName(key))) throw new Error("Dynamic expression")
    const definition = Object.hasOwn(functions, key) ? functions[key] : undefined
    functionReads.set(key, definition)
    bound()
    if (!definition) return
    const nested = new Set([...locals, ...definition.params])
    const visitKey = `${key}:${[...nested].sort().join(",")}`
    if (visited.has(visitKey)) return
    visited.add(visitKey)
    visit(parseExpression(definition.body), nested)
  }
  const visit = (node: AstNode, locals: ReadonlySet<string>) => {
    bound()
    switch (node.type) {
      case "number":
      case "string":
        return
      case "identifier":
        readVariable(node.name, locals)
        readFunction(node.name, locals)
        return
      case "call": {
        const name = node.name.toLowerCase()
        // Solvers infer unknowns; calculus may parse hidden strings/function values.
        // Parameter calls can dispatch to aliases passed by the caller.
        if (["solve", "linsolve", "deriv", "diff", "integrate"].includes(name) || locals.has(node.name))
          throw new Error("Dynamic expression")
        readVariable(node.name, locals)
        readFunction(node.name, locals)
        node.args.forEach((argument) => visit(argument, locals))
        return
      }
      case "invocation":
        throw new Error("Opaque invocation")
      case "pipe":
        if (node.right.type === "identifier" && locals.has(node.right.name)) throw new Error("Dynamic pipe target")
        visit(node.left, locals)
        visit(node.right, locals)
        return
      case "binary":
        visit(node.left, locals)
        visit(node.right, locals)
        return
      case "comparison":
        node.operands.forEach((operand) => visit(operand, locals))
        return
      case "unary":
      case "postfix":
      case "convert":
        visit(node.expr, locals)
        return
      case "array":
        node.elements.forEach((element) => visit(element, locals))
        return
      case "object":
        node.properties.forEach((property) => visit(property.value, locals))
        return
      case "member":
        visit(node.object, locals)
        return
      case "index":
        visit(node.object, locals)
        visit(node.index, locals)
        return
    }
  }
  try {
    visit(parseExpression(source), new Set())
    return {
      variables: Array.from(variableReads, ([name, value]) => [name, value, ownMetadata(variables, name)]),
      functions: [...functionReads],
    }
  } catch {
    return null
  }
}

function sameMetadata(a: ScalarMetadata | undefined, b: ScalarMetadata | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.kind === "recipe" || a.kind === "opaque" || b.kind === "recipe" || b.kind === "opaque") return false
  return sameExactValue(a, b)
}

export function dependenciesMatch(stamp: DependencyStamp | null, variables: Variables, functions: Functions): boolean {
  return (
    stamp !== null &&
    stamp.variables.every(
      ([name, value, exact]) => Object.is(variables[name], value) && sameMetadata(ownMetadata(variables, name), exact),
    ) &&
    stamp.functions.every(([name, value]) => functions[name] === value)
  )
}
