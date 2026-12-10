import { childBindings, readBinding } from "./bindings"
import type { BuiltinFunction } from "./builtins"
import { derivative, integral } from "./calculus"
import { numericProjection } from "./exact-scalar"
import { NOT_LAZY } from "./lazy"
import { toNum } from "./operations"
import { builtinCallName, type AstNode, type AstNodeOf } from "./parser"
import { literalAffineSlope } from "./polynomial"
import type { createSolver } from "./solver"
import {
  dependsOn,
  differentiateAst,
  differentiateWithSteps,
  expandAst,
  factorAst,
  formatSymbolicAst,
  integrateWithSteps,
  limitSymbolic,
  simplifyAst,
  symbolicSolve,
  taylorAst,
  type SymbolicStep,
} from "./symbolic-algebra"
import type { CustomFunctionDefinition, ExecutionContext } from "./types"

/** Record symbolic steps into diagnostics for explain.ts work cards. */
function attachSymbolicSteps(ctx: ExecutionContext, steps: SymbolicStep[], equations = false) {
  if (!ctx.diagnostics) return
  ctx.diagnostics.steps = steps.map((s) => ({ latex: s.expr, description: s.note }))
  if (equations) ctx.diagnostics.stepEquations = true
}

function varNameOfLimit(arg: AstNode): string | null {
  if (arg.type === "identifier") return arg.name
  if (arg.type === "string" && /^[A-Za-z_]\w*$/.test(arg.value)) return arg.value
  return null
}

/** Extract lhs/rhs from an equation AST (binary = or comparison node). */
function equationSides(node: AstNode): { lhs: AstNode; rhs: AstNode } | null {
  if (node.type === "binary" && (node.op === "=" || node.op === "==")) return { lhs: node.left, rhs: node.right }
  if (
    node.type === "comparison" &&
    node.operands.length === 2 &&
    (node.operators[0] === "=" || node.operators[0] === "==")
  )
    return { lhs: node.operands[0], rhs: node.operands[1] }
  return null
}

type RealFn = (x: number) => number
type SolveForRoots = ReturnType<typeof createSolver>["solveForRoots"]

interface Runtime {
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: unknown) => unknown
  parseExpression: (source: string) => AstNode
  /** A real function of x from a curve argument: an expression, a function name or a symbolic string. */
  callableFromAst: (node: AstNode, ctx: ExecutionContext, where: string) => (x: number) => number
  realSamples: (ast: AstNode, variable: string, ctx: ExecutionContext, where: string) => (x: number) => number
  customFunction: (name: string, ctx: ExecutionContext) => CustomFunctionDefinition | undefined
  resolveSymbolicAst: (arg: AstNode, ctx: ExecutionContext, boundVars: Set<string>, depth?: number) => AstNode
  parsedBody: (body: string) => AstNode
  isFunctionAlias: (value: unknown) => value is { __customFn: string }
  identifiersIn: (node: AstNode, out?: Set<string>) => Set<string>
  safeParse: (source: string) => AstNode | null
  functions: Record<string, BuiltinFunction>
  solveForRoots: SolveForRoots
}

/**
 * Calculus and algebra builtins that read their arguments as expressions: deriv, integrate, solve, limit, taylor, grad, simplify, expand and factor.
 * Returns NOT_LAZY when the call is not one of these, so the evaluator falls through.
 */
export function createCalculusCalls({
  evaluateAst,
  parseExpression,
  callableFromAst,
  realSamples,
  customFunction,
  resolveSymbolicAst,
  parsedBody,
  isFunctionAlias,
  identifiersIn,
  safeParse,
  functions,
  solveForRoots,
}: Runtime) {
  return function lazyCall(name: string, node: AstNodeOf<"call">, ctx: ExecutionContext, item: unknown): unknown {
    if (name === "deriv" || name === "diff" || name === "integrate") {
      const symbolicAstOf = (arg: AstNode): AstNode => (arg.type === "string" ? parseExpression(arg.value) : arg)
      const varNameOf = (arg: AstNode): string | null => {
        if (arg.type === "string" && /^[A-Za-z_]\w*$/.test(arg.value)) return arg.value
        if (arg.type === "identifier") return arg.name
        return null
      }
      const numericIn = (expr: AstNode, varName: string): RealFn => {
        const ast = resolveSymbolicAst(symbolicAstOf(expr), ctx, new Set([varName]))
        return realSamples(ast, varName, ctx, name)
      }
      // A literally affine expression — `1e12 + 1.03*x` — has its slope written
      // down exactly; sampling it against a large vertical offset quantizes
      // the probes instead. Inspecting syntax is not symbolic differentiation:
      // anything beyond literal affine coefficients falls back to the numeric
      // method untouched.
      const literalSlopeOf = (arg: AstNode, variable: string): number | null => {
        if (arg.type === "string") {
          try {
            return literalAffineSlope(parseExpression(arg.value), variable)
          } catch {
            return null
          }
        }
        if (arg.type === "identifier") {
          // A custom one-parameter function passed by its identifier: inspect
          // the body in its own parameter, resolving variables and aliases the
          // same way the callable itself does. A value binding never becomes a
          // new callable here, and a named builtin is never read as syntax.
          const binding = numericProjection(readBinding(ctx.variables, arg.name))
          if (binding !== undefined && !isFunctionAlias(binding)) return null
          const fn = customFunction(arg.name, ctx)
          if (!fn || !Array.isArray(fn.params) || fn.params.length !== 1) return null
          try {
            return literalAffineSlope(parsedBody(fn.body), fn.params[0])
          } catch {
            return null
          }
        }
        return literalAffineSlope(arg, variable)
      }
      const numericDeriv = (point: number, variable?: string): number => {
        const expr = node.args[0]
        const varName = variable ?? "x"
        const f = variable ? numericIn(expr, variable) : callableFromAst(expr, ctx, name)
        const slope = literalSlopeOf(expr, varName)
        // Even a written-down slope only counts where the function itself is
        // defined — validate the point before trusting the literals.
        if (slope !== null) {
          if (!Number.isFinite(f(point)))
            throw new Error(`${name}: the function isn't defined (or blows up) at that point`)
          return slope
        }
        // Constant expression not referencing the differentiation variable (e.g. deriv(pi, 1), a=5; deriv(a, 1))
        const isNamedCallable =
          expr.type === "identifier" &&
          (Boolean(customFunction(expr.name, ctx)) || Object.hasOwn(functions, builtinCallName(expr.name)))
        if (!isNamedCallable) {
          const symAst = resolveSymbolicAst(symbolicAstOf(expr), ctx, new Set([varName]))
          if (!dependsOn(symAst, varName)) {
            if (!Number.isFinite(f(point)))
              throw new Error(`${name}: the function isn't defined (or blows up) at that point`)
            return 0
          }
        }
        try {
          return derivative(f, point)
        } catch (err) {
          // If numeric probes failed on a smooth expression (inline or 1-arg custom function)
          // with catastrophic cancellation around 0 (e.g. sin(2x) - 2*sin(x)*cos(x)),
          // verify symbolically via differentiateAst (which rejects non-smooth floor/if/abs).
          let targetAst: AstNode | null = null
          let targetVar = varName
          if (!isNamedCallable) {
            targetAst = symbolicAstOf(expr)
          } else if (expr.type === "identifier") {
            const fn = customFunction(expr.name, ctx)
            if (fn && Array.isArray(fn.params) && fn.params.length === 1) {
              try {
                targetAst = parsedBody(fn.body)
                targetVar = fn.params[0]
              } catch {
                targetAst = null
              }
            }
          }
          if (targetAst) {
            try {
              const center = f(point)
              if (Number.isFinite(center)) {
                const symAst = resolveSymbolicAst(targetAst, ctx, new Set([targetVar]))
                const dAst = differentiateAst(symAst, targetVar)
                if (dAst.type === "number" && dAst.value === 0) return 0
                if (Math.abs(center) <= 1e-12) {
                  const df = numericIn(dAst, targetVar)
                  const h = 1e-3 * Math.max(1, Math.abs(point))
                  const d0 = df(point)
                  const dL = df(point - h)
                  const dR = df(point + h)
                  if (
                    Number.isFinite(d0) &&
                    Number.isFinite(dL) &&
                    Number.isFinite(dR) &&
                    Math.abs(d0) <= 1e-12 &&
                    Math.abs(dL) <= 1e-12 &&
                    Math.abs(dR) <= 1e-12
                  ) {
                    return 0
                  }
                }
              }
            } catch {
              /* keep the original derivative error */
            }
          }
          throw err
        }
      }
      if (name === "integrate") {
        if (node.args.length === 3) {
          const f = callableFromAst(node.args[0], ctx, name)
          const nums = node.args.slice(1).map((a) => toNum(evaluateAst(a, ctx, item), name))
          return integral(f, nums[0], nums[1])
        }
        if (node.args.length === 2) {
          const varName = varNameOf(node.args[1])
          if (!varName)
            throw new Error(
              "integrate needs (function, from, to), e.g. integrate(sin, 0, pi), or (expression, variable) for a symbolic antiderivative",
            )
          const withSteps = integrateWithSteps(
            resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set([varName])),
            varName,
          )
          if (withSteps === null)
            throw new Error(
              "integrate couldn't find a closed-form antiderivative — pass bounds for a definite integral, e.g. integrate(expr, 0, 1)",
            )
          attachSymbolicSteps(ctx, withSteps.steps)
          return `${formatSymbolicAst(withSteps.result)} + C`
        }
        if (node.args.length === 4) {
          const varName = varNameOf(node.args[1])
          if (!varName) throw new Error("integrate needs (expression, variable, from, to)")
          const f = numericIn(node.args[0], varName)
          const lo = toNum(evaluateAst(node.args[2], ctx, item), name)
          const hi = toNum(evaluateAst(node.args[3], ctx, item), name)
          return integral(f, lo, hi)
        }
        throw new Error(
          "integrate needs (function, from, to), (expression, variable), or (expression, variable, from, to)",
        )
      }
      // deriv / diff
      const isDeriv = name === "deriv" || name === "diff"
      if (isDeriv) {
        if (node.args.length === 1 && name === "diff") {
          const withSteps = differentiateWithSteps(
            resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set(["x"])),
            "x",
          )
          attachSymbolicSteps(ctx, withSteps.steps)
          return formatSymbolicAst(withSteps.result)
        }
        if (node.args.length === 2) {
          const varNode = node.args[1]
          // numeric when the second argument is or evaluates to a number
          const bound =
            varNode.type === "identifier" ? numericProjection(readBinding(ctx.variables, varNode.name)) : undefined
          const varName = varNameOf(varNode)
          if (typeof bound === "number") {
            return numericDeriv(bound)
          }
          if (varNode.type !== "string" && varNode.type !== "identifier") {
            const point = toNum(evaluateAst(varNode, ctx, item), name)
            return numericDeriv(point)
          }
          if (varName && varNode.type === "identifier" && readBinding(ctx.variables, varName) !== undefined) {
            return numericDeriv(toNum(evaluateAst(varNode, ctx, item), name))
          }
          if (varName) {
            const ast = resolveSymbolicAst(symbolicAstOf(node.args[0]), ctx, new Set([varName]))
            const withSteps = differentiateWithSteps(ast, varName)
            attachSymbolicSteps(ctx, withSteps.steps)
            return formatSymbolicAst(withSteps.result)
          }
          throw new Error("deriv needs (function, x) or (expression, variable)")
        }
        if (node.args.length === 3) {
          const varName = varNameOf(node.args[1])
          if (!varName) throw new Error("deriv needs (expression, variable, point)")
          const point = toNum(evaluateAst(node.args[2], ctx, item), name)
          return numericDeriv(point, varName)
        }
        throw new Error("deriv needs (function, x), (expression, variable), or (expression, variable, point)")
      }
    }

    if (name === "solve" && node.args.length >= 1 && node.args.length <= 3) {
      // Symbolic rearrangement: solve(v = u + a * t, t) or quoted equations
      // with unbound symbolic parameters. Numeric solves fall through unchanged.
      const first = node.args[0]
      const equationNode = first.type === "string" ? safeParse(first.value) : first
      if (equationNode && first.type !== "array") {
        const sides = equationSides(equationNode)
        const second = node.args[1]
        const targetVar =
          second === undefined
            ? undefined
            : second.type === "identifier"
              ? second.name
              : second.type === "string" && /^[A-Za-z_]\w*$/.test(second.value)
                ? second.value
                : undefined
        if (sides) {
          const names = identifiersIn(equationNode)
          if (targetVar) names.delete(targetVar)
          const constants = new Set(["pi", "e", "π", "tau", "infinity", "inf", "∞"])
          const unbound = [...names].filter(
            (n) =>
              !constants.has(n.toLowerCase()) && readBinding(ctx.variables, n) === undefined && !customFunction(n, ctx),
          )
          if (targetVar && unbound.length > 0) {
            const solved = symbolicSolve(sides.lhs, sides.rhs, targetVar)
            if (solved) {
              attachSymbolicSteps(ctx, solved.steps, true)
              if (solved.notice && ctx.diagnostics) ctx.diagnostics.solutionNotice = solved.notice
              return solved.solutions.length === 1
                ? formatSymbolicAst(solved.solutions[0])
                : solved.solutions.map(formatSymbolicAst).join(", ")
            }
          }
          if (first.type !== "string") {
            // Unquoted numeric equation: solve(2x + 3 = 11, x) behaves like the quoted form.
            const serialized = `${formatSymbolicAst(sides.lhs)} = ${formatSymbolicAst(sides.rhs)}`
            const guess = node.args[2] !== undefined ? toNum(evaluateAst(node.args[2], ctx, item), "solve") : undefined
            const solved = solveForRoots(
              serialized,
              ctx.variables || {},
              ctx.customFunctions,
              targetVar,
              guess,
              ctx.budget,
            )
            if ("identity" in solved) return solved.identity
            const { roots, numerical, completeSearch, periodic } = solved
            if (numerical && ctx.diagnostics) {
              ctx.diagnostics.rootSearch = true
              if (!completeSearch) ctx.diagnostics.numericalRoots = true
            }
            if (periodic && ctx.diagnostics) ctx.diagnostics.periodic = periodic
            return roots.length === 1 ? roots[0] : roots
          }
        }
      }
    }

    if (name === "limit") {
      if (node.args.length < 3 || node.args.length > 4)
        throw new Error("limit needs (expression, variable, point, direction?)")
      const varName = varNameOfLimit(node.args[1])
      if (!varName) throw new Error("limit needs a variable, like limit(sin(x)/x, x, 0)")
      const ast = resolveSymbolicAst(
        node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0],
        ctx,
        new Set([varName]),
      )
      const pointNode = node.args[2]
      let point: number | "infinity" | "-infinity"
      if (pointNode.type === "identifier" && /^(infinity|inf|∞)$/.test(pointNode.name)) point = "infinity"
      else if (
        pointNode.type === "unary" &&
        pointNode.op === "-" &&
        pointNode.expr.type === "identifier" &&
        /^(infinity|inf|∞)$/.test(pointNode.expr.name)
      )
        point = "-infinity"
      else {
        const p = toNum(evaluateAst(pointNode, ctx, item), "limit")
        if (!Number.isFinite(p)) point = p > 0 ? "infinity" : "-infinity"
        else point = p
      }
      let dir: "+" | "-" | null = null
      if (node.args.length === 4) {
        const d = node.args[3]
        const raw = d.type === "string" ? d.value : String(evaluateAst(d, ctx, item))
        if (raw === "+" || raw === "right") dir = "+"
        else if (raw === "-" || raw === "left") dir = "-"
        else throw new Error('limit direction must be "+" or "-"')
      }
      const evalNumeric = (a2: AstNode, x: number): number =>
        toNum(evaluateAst(a2, { ...ctx, variables: childBindings(ctx.variables, [varName], [x]) }), "limit")
      const out = limitSymbolic(ast, varName, point, dir, evalNumeric)
      attachSymbolicSteps(ctx, out.steps)
      return out.value
    }

    if (name === "taylor") {
      if (node.args.length < 2 || node.args.length > 4)
        throw new Error("taylor needs (expression, variable, center?, order?)")
      const varName = varNameOfLimit(node.args[1])
      if (!varName) throw new Error("taylor needs a variable, like taylor(sin(x), x, 0, 5)")
      const ast = resolveSymbolicAst(
        node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0],
        ctx,
        new Set([varName]),
      )
      const center = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "taylor") : 0
      const order = node.args.length >= 4 ? toNum(evaluateAst(node.args[3], ctx, item), "taylor") : 5
      const evalAtCenter = (a2: AstNode): number =>
        toNum(evaluateAst(a2, { ...ctx, variables: childBindings(ctx.variables, [varName], [center]) }), "taylor")
      const out = taylorAst(ast, varName, center, order, evalAtCenter)
      attachSymbolicSteps(ctx, out.steps)
      return formatSymbolicAst(out.result)
    }

    if (name === "grad") {
      if (node.args.length < 2) throw new Error("grad needs (expression, x, y, ...) or (expression, [x, y, ...])")
      let ast = node.args[0].type === "string" ? parseExpression(node.args[0].value) : node.args[0]
      let varNodes: AstNode[] = node.args.slice(1)
      if (varNodes.length === 1 && varNodes[0].type === "array")
        varNodes = (varNodes[0] as { elements: AstNode[] }).elements
      const names = varNodes.map(varNameOfLimit)
      if (names.some((n) => !n)) throw new Error("grad variables must be identifiers")
      ast = resolveSymbolicAst(ast, ctx, new Set(names as string[]))
      const stepsAll: SymbolicStep[] = []
      const parts = (names as string[]).map((vn) => {
        const ws = differentiateWithSteps(ast, vn)
        stepsAll.push({ expr: `∂f/∂${vn} = ${formatSymbolicAst(ws.result)}`, note: `Partial derivative in ${vn}` })
        return formatSymbolicAst(ws.result)
      })
      attachSymbolicSteps(ctx, stepsAll)
      return parts
    }

    if (name === "simplify" || name === "expand" || name === "factor") {
      if (node.args.length !== 1) throw new Error(`${name} needs one expression, like ${name}(x^2 + 2x^2)`)
      const arg = node.args[0]
      const ast = resolveSymbolicAst(arg.type === "string" ? parseExpression(arg.value) : arg, ctx, new Set())
      const out = name === "simplify" ? simplifyAst(ast) : name === "expand" ? expandAst(ast) : factorAst(ast)
      return formatSymbolicAst(out)
    }

    return NOT_LAZY
  }
}
