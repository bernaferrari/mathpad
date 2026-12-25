import { childBindings, readBinding } from "./bindings"
import type { BuiltinFunction } from "./builtins"
import { derivative, integral } from "./calculus"
import { numericProjection } from "./exact-scalar"
import { NOT_LAZY } from "./lazy"
import { inequalitiesIn, type Inequality } from "./inequality"
import { cancelCommonFactor } from "./rational-function"
import { findEquationSign, topLevelArgs } from "./source"
import { toNum } from "./operations"
import { builtinCallName, type AstNode, type AstNodeOf } from "./parser"
import { literalAffineSlope } from "./polynomial"
import type { EquationSides } from "./solver"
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

function variableName(arg: AstNode): string | null {
  if (arg.type === "identifier") return arg.name
  if (arg.type === "string" && /^[A-Za-z_]\w*$/.test(arg.value)) return arg.value
  return null
}

/** Extract lhs/rhs from an equation AST (binary = or comparison node). */
function equationSides(node: AstNode): EquationSides | null {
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
  substituteAst: (node: AstNode, map: Map<string, AstNode>) => AstNode
  solveEquation: (eq: string | EquationSides, ctx: ExecutionContext, targetVar?: string, guess?: number) => unknown
  solveLinearSystem: (equations: (string | EquationSides)[], ctx: ExecutionContext, names?: string[]) => string
  solveInequality: (node: AstNode, conditions: Inequality[], ctx: ExecutionContext, target?: string) => string
  safeParse: (source: string) => AstNode | null
  functions: Record<string, BuiltinFunction>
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
  substituteAst,
  solveEquation,
  solveLinearSystem,
  solveInequality,
  safeParse,
  functions,
}: Runtime) {
  /** `solve("x + y = 5, x - y = 1")`, `solve([x + y = 5, x - y = 1])` or `solve(x + y = 5, x - y = 1)`. */
  const systemIn = (args: AstNode[]): { equations: (string | EquationSides)[]; names?: string[] } | null => {
    const first = args[0]
    if (first.type === "string") {
      const parts = topLevelArgs(first.value)
      return args.length === 1 && parts.length > 1 && parts.every((part) => findEquationSign(part) >= 0)
        ? { equations: parts }
        : null
    }
    const listed = first.type === "array" ? first.elements : args.length > 1 ? args : []
    const equations = listed.map((entry) =>
      entry.type === "string" && first.type === "array" ? entry.value : equationSides(entry),
    )
    if (equations.length < 2 || equations.some((entry) => entry === null)) return null
    if (first.type !== "array") return { equations: equations as EquationSides[] }
    if (args.length > 2) return null
    const targets = args[1]?.type === "array" ? args[1].elements.map(variableName) : undefined
    if (args[1] && (!targets || targets.some((target) => !target)))
      throw new Error("List the unknowns in brackets — like solve([x + y = 5, x - y = 1], [x, y])")
    return { equations: equations as (string | EquationSides)[], names: targets as string[] | undefined }
  }

  /** Show the derivative or antiderivative behind a number, when there is one to show. */
  const showWork = (node: AstNode, ctx: ExecutionContext, work: () => { expression: string; note: string } | null) => {
    if (!ctx.diagnostics || ctx.diagnostics.root !== node) return
    try {
      const row = work()
      if (row) ctx.diagnostics.work = [row]
    } catch {
      /* The answer stands without extra working. */
    }
  }
  const curveAst = (expr: AstNode, variable: string, ctx: ExecutionContext): AstNode => {
    const isName =
      expr.type === "identifier" &&
      (Boolean(customFunction(expr.name, ctx)) || Object.hasOwn(functions, builtinCallName(expr.name)))
    const body: AstNode = isName
      ? { type: "call", name: (expr as AstNodeOf<"identifier">).name, args: [{ type: "identifier", name: variable }] }
      : expr.type === "string"
        ? parseExpression(expr.value)
        : expr
    return resolveSymbolicAst(body, ctx, new Set([variable]))
  }
  const agrees = (a: unknown, b: number) =>
    typeof a === "number" && Number.isFinite(a) && Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(b))

  const definiteIntegral = (
    node: AstNodeOf<"call">,
    ctx: ExecutionContext,
    f: RealFn,
    variable: string,
    lo: { node: AstNode; value: number },
    hi: { node: AstNode; value: number },
  ): number => {
    const value = integral(f, lo.value, hi.value)
    showWork(node, ctx, () => {
      const solved = integrateWithSteps(curveAst(node.args[0], variable, ctx), variable)
      if (!solved) return null
      const at = (bound: AstNode) => substituteAst(solved.result, new Map([[variable, bound]]))
      const quiet = { ...ctx, diagnostics: undefined }
      const difference: AstNode = { type: "binary", op: "-", left: at(hi.node), right: at(lo.node) }
      if (!agrees(evaluateAst(difference, quiet), value)) return null
      return {
        expression: `(${formatSymbolicAst(at(hi.node))}) - (${formatSymbolicAst(at(lo.node))})`,
        note: `Put the limits into ${formatSymbolicAst(solved.result)}`,
      }
    })
    return value
  }

  return function lazyCall(name: string, node: AstNodeOf<"call">, ctx: ExecutionContext, item: unknown): unknown {
    if (name === "deriv" || name === "diff" || name === "integrate") {
      const symbolicAstOf = (arg: AstNode): AstNode => (arg.type === "string" ? parseExpression(arg.value) : arg)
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
      const slopeAt = (point: number, pointNode: AstNode, variable?: string): number => {
        const value = numericDeriv(point, variable)
        showWork(node, ctx, () => {
          const varName = variable ?? "x"
          const curve = curveAst(node.args[0], varName, ctx)
          if (!dependsOn(curve, varName)) return null
          const { result } = differentiateWithSteps(curve, varName)
          if (!dependsOn(result, varName)) return { expression: formatSymbolicAst(result), note: "Differentiate" }
          const there = substituteAst(result, new Map([[varName, pointNode]]))
          if (!agrees(evaluateAst(there, { ...ctx, diagnostics: undefined }), value)) return null
          return {
            expression: formatSymbolicAst(there),
            note: `The derivative is ${formatSymbolicAst(result)}; put in ${varName} = ${formatSymbolicAst(pointNode)}`,
          }
        })
        return value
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
          return definiteIntegral(
            node,
            ctx,
            f,
            "x",
            { node: node.args[1], value: nums[0] },
            { node: node.args[2], value: nums[1] },
          )
        }
        if (node.args.length === 2) {
          const varName = variableName(node.args[1])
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
          const varName = variableName(node.args[1])
          if (!varName) throw new Error("integrate needs (expression, variable, from, to)")
          const f = numericIn(node.args[0], varName)
          const lo = toNum(evaluateAst(node.args[2], ctx, item), name)
          const hi = toNum(evaluateAst(node.args[3], ctx, item), name)
          return definiteIntegral(
            node,
            ctx,
            f,
            varName,
            { node: node.args[2], value: lo },
            { node: node.args[3], value: hi },
          )
        }
        throw new Error(
          "integrate needs (function, from, to), (expression, variable), or (expression, variable, from, to)",
        )
      }
      // deriv / diff
      if (node.prime) {
        // f'(3), f''(x): the function is named, so only its argument decides the kind of answer.
        const [fn, at] = node.args as [AstNodeOf<"identifier">, AstNode]
        const known = customFunction(fn.name, ctx) || Object.hasOwn(functions, builtinCallName(fn.name))
        if (!known) throw new Error(`Unknown function: ${fn.name}`)
        const symbolic =
          at.type === "identifier" &&
          readBinding(ctx.variables, at.name) === undefined &&
          !/^(?:pi|π|e|tau|phi)$/i.test(at.name)
        if (!symbolic && node.prime === 1) return slopeAt(toNum(evaluateAst(at, ctx, item), "deriv"), at)
        const variable = symbolic ? at.name : "x"
        let curve = curveAst(fn, variable, ctx)
        for (let k = 1; k < node.prime; k++) curve = differentiateAst(curve, variable)
        const last = differentiateWithSteps(curve, variable)
        if (symbolic) {
          attachSymbolicSteps(ctx, last.steps)
          return formatSymbolicAst(last.result)
        }
        const value = realSamples(last.result, variable, ctx, "deriv")(toNum(evaluateAst(at, ctx, item), "deriv"))
        if (!Number.isFinite(value)) throw new Error("deriv: the function isn't defined (or blows up) at that point")
        showWork(node, ctx, () => ({
          expression: formatSymbolicAst(substituteAst(last.result, new Map([[variable, at]]))),
          note: `Differentiated ${node.prime} times: ${formatSymbolicAst(last.result)}`,
        }))
        return value
      }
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
          const varName = variableName(varNode)
          if (typeof bound === "number") {
            return slopeAt(bound, varNode)
          }
          if (varNode.type !== "string" && varNode.type !== "identifier") {
            const point = toNum(evaluateAst(varNode, ctx, item), name)
            return slopeAt(point, varNode)
          }
          if (varName && varNode.type === "identifier" && readBinding(ctx.variables, varName) !== undefined) {
            return slopeAt(toNum(evaluateAst(varNode, ctx, item), name), varNode)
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
          const varName = variableName(node.args[1])
          if (!varName) throw new Error("deriv needs (expression, variable, point)")
          const point = toNum(evaluateAst(node.args[2], ctx, item), name)
          return slopeAt(point, node.args[2], varName)
        }
        throw new Error("deriv needs (function, x), (expression, variable), or (expression, variable, point)")
      }
    }

    if (name === "solve" && node.args.length >= 1) {
      const system = systemIn(node.args)
      if (system) return solveLinearSystem(system.equations, ctx, system.names)
    }
    if (name === "solve" && node.args.length >= 1 && node.args.length <= 3) {
      const written = node.args[0].type === "string" ? safeParse(node.args[0].value) : node.args[0]
      const conditions = written && inequalitiesIn(written)
      if (written && conditions) {
        const target = node.args[1] && variableName(node.args[1])
        if (node.args.length > 2 || target === null)
          throw new Error("Choose a variable to solve for, like solve(2x + 1 > 5, x)")
        return solveInequality(written, conditions, ctx, target)
      }
      // Symbolic rearrangement: solve(v = u + a * t, t) or quoted equations
      // with unbound symbolic parameters. A target is a binder in both spellings.
      const first = node.args[0]
      const equationNode = first.type === "string" ? safeParse(first.value) : first
      if (equationNode && first.type !== "array") {
        const sides = equationSides(equationNode)
        const second = node.args[1]
        const targetVar = second ? (variableName(second) ?? undefined) : undefined
        if (sides) {
          if (second && !targetVar) throw new Error("Choose a variable to solve for, like solve(x^2 = 9, x)")
          const names = identifiersIn(equationNode)
          if (targetVar) names.delete(targetVar)
          const constants = new Set(["pi", "e", "π", "tau", "infinity", "inf", "∞"])
          const unbound = [...names].filter(
            (n) =>
              !constants.has(n.toLowerCase()) && readBinding(ctx.variables, n) === undefined && !customFunction(n, ctx),
          )
          if (targetVar && unbound.length > 0) {
            // Bound coefficients still affect the domain, even when another
            // parameter leaves the answer symbolic. Never replace the target.
            const known = new Map<string, AstNode>()
            for (const name of names) {
              const value = numericProjection(readBinding(ctx.variables, name))
              if (typeof value === "number" && Number.isFinite(value)) known.set(name, { type: "number", value })
            }
            const solved = symbolicSolve(
              substituteAst(sides.lhs, known),
              substituteAst(sides.rhs, known),
              targetVar,
              ctx.budget,
              (name) => readBinding(ctx.variables, name) !== undefined || !!customFunction(name, ctx),
            )
            if (solved) {
              attachSymbolicSteps(ctx, solved.steps, true)
              if (solved.notice && ctx.diagnostics) ctx.diagnostics.solutionNotice = solved.notice
              return solved.solutions.length === 1
                ? formatSymbolicAst(solved.solutions[0])
                : solved.solutions.map(formatSymbolicAst).join(", ")
            }
          }
          const guess = node.args[2] === undefined ? undefined : toNum(evaluateAst(node.args[2], ctx, item), "solve")
          return solveEquation(first.type === "string" ? first.value : sides, ctx, targetVar, guess)
        }
      }
    }

    if (name === "limit") {
      if (node.args.length < 3 || node.args.length > 4)
        throw new Error("limit needs (expression, variable, point, direction?)")
      const varName = variableName(node.args[1])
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
      const varName = variableName(node.args[1])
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
      const names = varNodes.map(variableName)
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
      const names = name === "simplify" ? [...identifiersIn(ast)] : []
      const cancelled = names.length === 1 ? cancelCommonFactor(ast, names[0]) : null
      if (cancelled) {
        if (ctx.diagnostics) ctx.diagnostics.solutionNotice = `where ${formatSymbolicAst(cancelled.excluded)} ≠ 0`
        return formatSymbolicAst(
          simplifyAst({ type: "binary", op: "/", left: cancelled.numerator, right: cancelled.denominator }),
        )
      }
      const out = name === "simplify" ? simplifyAst(ast) : name === "expand" ? expandAst(ast) : factorAst(ast)
      return formatSymbolicAst(out)
    }

    return NOT_LAZY
  }
}
