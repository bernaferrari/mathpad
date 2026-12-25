import { childBindings, readBinding } from "./bindings"
import { numericProjection } from "./exact-scalar"
import { NOT_LAZY } from "./lazy"
import { ExecutionBudget, ExecutionLimitError } from "./limits"
import { evalBinary, toNum } from "./operations"
import type { AstNode, AstNodeOf } from "./parser"
import type { ExecutionContext } from "./types"

/** Text of a string-literal argument, such as a plot label. */
function stringLiteral(node: AstNode | undefined): string | undefined {
  return node?.type === "string" ? node.value : undefined
}

/** A finite domain can still overflow when multiplied by the sample index. */
function gridPoint(lo: number, hi: number, index: number, count: number) {
  if (index === 0) return lo
  if (index === count) return hi
  const offset = (hi - lo) * index
  if (Number.isFinite(offset)) return lo + offset / count
  const t = index / count
  return lo * (1 - t) + hi * t
}

interface Runtime {
  evaluateAst: (node: AstNode, ctx: ExecutionContext, item?: unknown) => unknown
  parseExpression: (source: string) => AstNode
  /** A real function of x from a curve argument: an expression, a function name or a symbolic string. */
  callableFromAst: (node: AstNode, ctx: ExecutionContext, where: string) => (x: number) => number
}

/**
 * Graph builtins: plot(f, a, b), parametric, polar and implicit curves.
 * Returns NOT_LAZY when the call is not one of these, so the evaluator falls through.
 */
export function createPlotCalls({ evaluateAst, parseExpression, callableFromAst }: Runtime) {
  return function lazyCall(name: string, node: AstNodeOf<"call">, ctx: ExecutionContext, item: unknown): unknown {
    if (name === "plot") {
      // plot(f, min?, max?) samples an expression or function as a line plot.
      const first = node.args[0]
      if (!first) throw new Error("plot needs a function or a list of values")
      const listFirst =
        first.type === "array" ||
        (first.type === "identifier" && Array.isArray(numericProjection(readBinding(ctx.variables, first.name))))
      if (!listFirst && node.args.length !== 2 && node.args.length !== 4) {
        const budget2 = ctx.budget ?? new ExecutionBudget()
        const samples = 200
        const lo = node.args.length >= 2 ? toNum(evaluateAst(node.args[1], ctx, item), "plot") : -10
        const hi = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "plot") : 10
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
          throw new Error("plot range min must be less than max")
        const f = callableFromAst(first, ctx, "plot")
        const data: { x: number; y: number | null }[] = []
        for (let k = 0; k <= samples; k++) {
          budget2.check()
          const x = gridPoint(lo, hi, k, samples)
          let y: number | null = null
          try {
            const v = f(x)
            if (typeof v === "number" && Number.isFinite(v)) y = v
          } catch (error) {
            if (error instanceof ExecutionLimitError) throw error
            // Undefined samples leave gaps in the curve.
          }
          data.push({ x, y })
        }
        const out: Record<string, unknown> = {
          __custom_type: "plot",
          kind: "line",
          sampled: true,
          data,
          xKey: "x",
          yKeys: ["y"],
          chartType: "line",
        }
        if (first.type === "identifier") out.label = first.name
        return out
      }
    }

    if (name === "parametric" || name === "polar") {
      const budget2 = ctx.budget ?? new ExecutionBudget()
      const varName = "t"
      const astOf = (arg: AstNode) => (arg.type === "string" ? parseExpression(arg.value) : arg)
      const sampleCount = 240
      if (name === "parametric") {
        if (node.args.length < 2 || node.args.length > 4)
          throw new Error("parametric needs (xExpr, yExpr, tMin?, tMax?)")
        const xAst = astOf(node.args[0])
        const yAst = astOf(node.args[1])
        const lo = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "parametric") : 0
        const hi = node.args.length >= 4 ? toNum(evaluateAst(node.args[3], ctx, item), "parametric") : 2 * Math.PI
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
          throw new Error("parametric range min must be less than max")
        const data: { x: number; y: number | null }[] = []
        for (let k = 0; k <= sampleCount; k++) {
          budget2.check()
          const t = gridPoint(lo, hi, k, sampleCount)
          const scoped = { ...ctx, variables: childBindings(ctx.variables, [varName, "theta"], [t, t]) }
          let point: { x: number; y: number | null } = { x: 0, y: null }
          try {
            const x = toNum(evaluateAst(xAst, scoped), "parametric")
            const y = toNum(evaluateAst(yAst, scoped), "parametric")
            if (Number.isFinite(x) && Number.isFinite(y)) point = { x, y }
          } catch (error) {
            if (error instanceof ExecutionLimitError) throw error
            /* singular parameter values break the curve */
          }
          data.push(point)
        }
        return {
          __custom_type: "plot",
          kind: "parametric",
          data,
          chartType: "parametric",
          label:
            node.args[0].type === "string" || node.args[1].type === "string"
              ? `(${stringLiteral(node.args[0]) ?? "x"}, ${stringLiteral(node.args[1]) ?? "y"})`
              : "parametric",
        }
      }
      // polar(rExpr, thetaMin?, thetaMax?)
      if (node.args.length < 1 || node.args.length > 3) throw new Error("polar needs (rExpr, thetaMin?, thetaMax?)")
      const rAst = astOf(node.args[0])
      const lo = node.args.length >= 2 ? toNum(evaluateAst(node.args[1], ctx, item), "polar") : 0
      const hi = node.args.length >= 3 ? toNum(evaluateAst(node.args[2], ctx, item), "polar") : 2 * Math.PI
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)
        throw new Error("polar range min must be less than max")
      const data: { x: number; y: number | null }[] = []
      for (let k = 0; k <= sampleCount; k++) {
        budget2.check()
        const theta = gridPoint(lo, hi, k, sampleCount)
        const scoped = { ...ctx, variables: childBindings(ctx.variables, ["theta", "t"], [theta, theta]) }
        let point: { x: number; y: number | null } = { x: 0, y: null }
        try {
          const r = toNum(evaluateAst(rAst, scoped), "polar")
          if (Number.isFinite(r)) point = { x: r * Math.cos(theta), y: r * Math.sin(theta) }
        } catch (error) {
          if (error instanceof ExecutionLimitError) throw error
          /* singular angles break the curve */
        }
        data.push(point)
      }
      return {
        __custom_type: "plot",
        kind: "polar",
        data,
        chartType: "polar",
        label: stringLiteral(node.args[0]) ?? "polar",
      }
    }

    if (name === "implicit") {
      if (node.args.length < 1 || node.args.length > 5)
        throw new Error("implicit needs (equation, xMin?, xMax?, yMin?, yMax?)")
      const budget2 = ctx.budget ?? new ExecutionBudget()
      const src = node.args[0].type === "string" ? node.args[0].value : null
      let lhsAst: AstNode, rhsAst: AstNode
      if (src !== null) {
        const eqMatch = src.match(/==|=/)
        if (!eqMatch || eqMatch.index === undefined)
          throw new Error('implicit needs an equation like implicit("x^2 + y^2 = 25")')
        lhsAst = parseExpression(src.slice(0, eqMatch.index).trim())
        rhsAst = parseExpression(src.slice(eqMatch.index + eqMatch[0].length).trim())
      } else {
        const eq = node.args[0]
        if (eq.type === "comparison" && eq.operands?.length === 2 && ["=", "=="].includes(eq.operators?.[0])) {
          lhsAst = eq.operands[0]
          rhsAst = eq.operands[1]
        } else if (eq.type === "binary" && ["=", "=="].includes(eq.op)) {
          lhsAst = eq.left
          rhsAst = eq.right
        } else {
          throw new Error('implicit needs an equation like implicit("x^2 + y^2 = 25")')
        }
      }
      const num = (i: number, fallback: number) =>
        node.args.length > i ? toNum(evaluateAst(node.args[i], ctx, item), "implicit") : fallback
      const xMin = num(1, -10),
        xMax = num(2, 10),
        yMin = num(3, -10),
        yMax = num(4, 10)
      if (
        !Number.isFinite(xMin) ||
        !Number.isFinite(xMax) ||
        xMin >= xMax ||
        !Number.isFinite(yMin) ||
        !Number.isFinite(yMax) ||
        yMin >= yMax
      )
        throw new Error("implicit range min must be less than max")
      // A positive power and its base have the same zero set. Sampling the
      // base preserves the sign across tangencies such as (x-y)^2 = 0.
      const zeroBase = (expression: AstNode): AstNode => {
        while (
          expression.type === "binary" &&
          expression.op === "^" &&
          expression.right.type === "number" &&
          Number.isInteger(expression.right.value) &&
          expression.right.value > 0
        )
          expression = expression.left
        return expression
      }
      if (rhsAst.type === "number" && rhsAst.value === 0) lhsAst = zeroBase(lhsAst)
      else if (lhsAst.type === "number" && lhsAst.value === 0) rhsAst = zeroBase(rhsAst)
      const residual = (x: number, y: number): number => {
        budget2.check()
        const scoped = { ...ctx, variables: childBindings(ctx.variables, ["x", "y"], [x, y]) }
        try {
          const value = evalBinary("-", evaluateAst(lhsAst, scoped), evaluateAst(rhsAst, scoped))
          return typeof value === "number" && Number.isFinite(value) ? value : NaN
        } catch (error) {
          if (error instanceof ExecutionLimitError) throw error
          return NaN
        }
      }
      const gridN = 48
      const xAt = (col: number) => gridPoint(xMin, xMax, col, gridN)
      const yAt = (row: number) => gridPoint(yMin, yMax, row, gridN)
      const values: number[][] = []
      for (let row = 0; row <= gridN; row++) {
        const y = yAt(row)
        const line: number[] = []
        for (let col = 0; col <= gridN; col++) line.push(residual(xAt(col), y))
        values.push(line)
      }
      // marching squares: linearly interpolated zero-contour segments
      const segments: [number, number, number, number][] = []
      for (let row = 0; row < gridN; row++) {
        for (let col = 0; col < gridN; col++) {
          const tl = values[row][col],
            tr = values[row][col + 1]
          const bl = values[row + 1][col],
            br = values[row + 1][col + 1]
          if (![tl, tr, bl, br].every(Number.isFinite)) continue
          const corners = [tl, tr, br, bl] // clockwise: tl tr br bl
          const pts = [
            [xAt(col), yAt(row)],
            [xAt(col + 1), yAt(row)],
            [xAt(col + 1), yAt(row + 1)],
            [xAt(col), yAt(row + 1)],
          ]
          const crossings: number[][] = []
          for (let e = 0; e < 4; e++) {
            const v1 = corners[e],
              v2 = corners[(e + 1) % 4]
            // strict sign partition, zero counts as the non-negative side: a contour
            // through a single grid vertex still produces exactly 0, 2, or 4 crossings.
            if (v1 < 0 === v2 < 0) continue
            const [x1, y1] = pts[e],
              [x2, y2] = pts[(e + 1) % 4]
            const at = (t: number) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as const
            if (v1 === 0 || v2 === 0) {
              crossings.push(v1 === 0 ? [x1, y1] : [x2, y2])
              continue
            }
            let lo = 0,
              hi = 1,
              left = v1,
              right = v2
            const tolerance = 1e-4 * Math.max(Math.abs(v1), Math.abs(v2))
            // A sign change alone also brackets a pole or a jump. Keep an
            // edge only when refinement finds a finite residual near zero.
            for (let iteration = 0; iteration < 16; iteration++) {
              const scale = Math.max(Math.abs(left), Math.abs(right))
              const fraction = left / scale / (left / scale - right / scale)
              const t = lo + (hi - lo) * Math.min(0.9, Math.max(0.1, fraction))
              const [x, y] = at(t)
              const value = residual(x, y)
              if (!Number.isFinite(value)) break
              if (Math.abs(value) <= tolerance) {
                crossings.push([x, y])
                break
              }
              if (value < 0 === left < 0) {
                lo = t
                left = value
              } else {
                hi = t
                right = value
              }
            }
          }
          if (crossings.length === 2)
            segments.push([crossings[0][0], crossings[0][1], crossings[1][0], crossings[1][1]])
          else if (crossings.length === 4)
            for (let e = 0; e < 4; e += 2)
              segments.push([crossings[e][0], crossings[e][1], crossings[e + 1][0], crossings[e + 1][1]])
        }
      }
      return {
        __custom_type: "plot",
        kind: "implicit",
        segments,
        bounds: [xMin, xMax, yMin, yMax],
        data: [],
        chartType: "implicit",
        label: src ?? "implicit",
      }
    }

    return NOT_LAZY
  }
}
