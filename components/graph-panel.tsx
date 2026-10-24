"use client";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { X, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
  Legend,
  Area,
  ComposedChart,
} from "recharts";
import {
  evaluateExpression,
  parseExpression,
  evaluateAst,
} from "@/lib/calculator";
import type {
  CustomFunctionDefinition,
  AstNode,
  ExecutionContext,
} from "@/lib/calculator";
import { useMemo, useState } from "react";

interface GraphPanelProps {
  expressions: string[];
  variables: Record<string, number | number[]>;
  functions: Record<string, CustomFunctionDefinition>;
  onClose: (expression: string) => void;
}

export function GraphPanel({
  expressions,
  variables,
  functions,
  onClose,
}: GraphPanelProps) {
  if (expressions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-center p-6">
        <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="text-muted-foreground"
          >
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
          </svg>
        </div>
        <p className="text-sm text-muted-foreground">No graphs yet</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Try: <code className="px-1 py-0.5 rounded bg-muted">x^2 =&gt;</code>
        </p>
      </div>
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-4">
        {expressions.map((expr, idx) => (
          <GraphCard
            key={`${expr}-${idx}`}
            expression={expr}
            variables={variables}
            functions={functions}
            onClose={() => onClose(expr)}
            colorIndex={idx}
          />
        ))}
      </div>
    </ScrollArea>
  );
}

const COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

function GraphCard({
  expression,
  variables,
  functions,
  onClose,
  colorIndex = 0,
}: {
  expression: string;
  variables: Record<string, number | number[]>;
  functions: Record<string, CustomFunctionDefinition>;
  onClose: () => void;
  colorIndex?: number;
}) {
  const [range, setRange] = useState({ min: -10, max: 10 });
  const color = COLORS[colorIndex % COLORS.length];

  const data = useMemo(() => {
    // 1. Try to evaluate as a static expression first (e.g. plot([...]))
    try {
      const res = evaluateExpression(expression, variables, false, functions);
      if (res.type === "plot") {
        const plotVal = res.value as any;
        return {
          points: plotVal.data,
          type: plotVal.chartType || "line",
          xKey: plotVal.xKey || "x",
          yKeys: plotVal.yKeys || ["y"],
        };
      }
    } catch {
      // Continue to function sampling
    }

    // 2. Check for Special Visualizations (e.g. integrate)
    try {
      const ast = parseExpression(expression);
      if (
        ast.type === "call" &&
        ast.name.toLowerCase() === "integrate" &&
        ast.args.length >= 3
      ) {
        // integrate(f, min, max)
        const ctx: ExecutionContext = {
          variables,
          customFunctions: functions,
          evaluateAst, // Recursive ref
          opsCount: 0,
          startTime: Date.now(),
          depth: 0,
        };

        const min = Number(evaluateAst(ast.args[1], ctx));
        const max = Number(evaluateAst(ast.args[2], ctx));
        const fnNode = ast.args[0];

        // Determine function evaluator
        let evaluator: (x: number) => number;
        if (fnNode.type === "string") {
          // integrate("x^2", ...)
          evaluator = (x) =>
            Number(
              evaluateExpression(
                fnNode.value,
                { ...variables, x },
                false,
                functions,
              ).value,
            );
        } else {
          // integrate(x^2, ...) or integrate(sin(x), ...)
          // We need to evaluate the AST with x injected
          // BUT: if fnNode is just an identifier "f", we need to look it up?
          // evaluateAst handles identifiers.
          // If the expression is `integrate(x^2, 0, 1)`, AST for arg0 is `binary ^`.
          // evaluating it with x in variables works.
          evaluator = (x) =>
            Number(
              evaluateAst(fnNode, { ...ctx, variables: { ...variables, x } }),
            );
        }

        if (!isNaN(min) && !isNaN(max)) {
          const points = [];
          const areaPoints = [];
          // Plot slightly wider than min-max to show context
          const span = max - min;
          const padding = span * 0.2;
          const plotMin = min - padding;
          const plotMax = max + padding;
          const step = span / 100 || 0.1;

          for (let x = plotMin; x <= plotMax; x += step) {
            const y = evaluator(x);
            if (!isNaN(y) && isFinite(y)) {
              const p = { x: Number(x.toFixed(3)), y: Number(y.toFixed(4)) };
              points.push(p);
              // Add to area if within range
              if (x >= min && x <= max) {
                areaPoints.push(p);
              }
            }
          }
          // Explicitly add min/max points to area to ensure clean edges
          const yMin = evaluator(min);
          const yMax = evaluator(max);
          if (!isNaN(yMin)) areaPoints.unshift({ x: min, y: yMin });
          if (!isNaN(yMax)) areaPoints.push({ x: max, y: yMax });
          areaPoints.sort((a, b) => a.x - b.x);

          return {
            points,
            areaPoints,
            type: "area", // Custom type to trigger ComposedChart
            xKey: "x",
            yKeys: ["y"],
          };
        }
      }

      // Check for Equations (LHS = RHS) to visualize Roots
      if (ast.type === "binary" && ast.op === "=") {
        // Plot f(x) = LHS - RHS
        const ctx: ExecutionContext = {
          variables,
          customFunctions: functions,
          evaluateAst,
          opsCount: 0,
          startTime: Date.now(),
          depth: 0,
        };

        // Helper to evaluate f(x) = LHS - RHS
        const evaluator = (val: number) => {
          const v = { ...variables, x: val };
          const l = Number(evaluateAst(ast.left, { ...ctx, variables: v }));
          const r = Number(evaluateAst(ast.right, { ...ctx, variables: v }));
          return l - r;
        };

        const points = [];
        const roots = [];

        const step = (range.max - range.min) / 150; // Higher prod resolution
        let prevY = NaN;
        let prevX = NaN;

        for (let x = range.min; x <= range.max; x += step) {
          const y = evaluator(x);
          if (!isNaN(y) && isFinite(y)) {
            points.push({ x: Number(x.toFixed(3)), y: Number(y.toFixed(4)) });

            // Detect sign change (Root crossing)
            if (
              !isNaN(prevY) &&
              Math.sign(y) !== Math.sign(prevY) &&
              Math.sign(y) !== 0 &&
              Math.sign(prevY) !== 0
            ) {
              // Linear interpolation for more precise root
              const ratio = Math.abs(prevY) / (Math.abs(prevY) + Math.abs(y));
              const rootX = prevX + ratio * (x - prevX);
              roots.push({
                x: Number(rootX.toFixed(4)),
                y: 0,
                r: 4,
                fill: "hsl(var(--destructive))",
              });
            } else if (y === 0) {
              roots.push({ x, y: 0, r: 4, fill: "hsl(var(--destructive))" });
            }
          }
          prevX = x;
          prevY = y;
        }

        return {
          points,
          roots,
          type: "roots",
          xKey: "x",
          yKeys: ["y"],
        };
      }
    } catch (e) {
      console.error("Graph parsing error", e);
    }

    // 3. Fallback: Sampling for functions f(x)
    const points = [];
    const variable = expression.match(/\b([xyz])\b/)?.[1] || "x";
    const step = (range.max - range.min) / 100;

    // Convert to number-only vars
    const numVars: Record<string, number> = {};
    for (const [k, v] of Object.entries(variables)) {
      if (typeof v === "number") numVars[k] = v;
    }

    for (let i = range.min; i <= range.max; i += step) {
      try {
        const result = evaluateExpression(
          expression,
          { ...numVars, [variable]: i },
          false,
          functions,
        );
        if (result.type === "number") {
          const y = result.value as number;
          if (!isNaN(y) && isFinite(y) && Math.abs(y) < 1000) {
            points.push({ x: Number(i.toFixed(3)), y: Number(y.toFixed(4)) });
          }
        }
      } catch {
        // Skip invalid points
      }
    }

    return { points, type: "line", xKey: "x", yKeys: ["y"] };
  }, [expression, variables, functions, range]);

  const zoomIn = () => {
    const center = (range.max + range.min) / 2;
    const newRange = (range.max - range.min) / 4;
    setRange({ min: center - newRange, max: center + newRange });
  };

  const zoomOut = () => {
    const center = (range.max + range.min) / 2;
    const newRange = range.max - range.min;
    setRange({ min: center - newRange, max: center + newRange });
  };

  const reset = () => setRange({ min: -10, max: 10 });

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden transition-all hover:shadow-md">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-muted/40">
        <code className="text-xs font-mono font-medium text-foreground truncate flex-1 mr-2">
          f(x) = {expression}
        </code>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={zoomIn}
          >
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={zoomOut}
          >
            <ZoomOut className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={reset}
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 hover:bg-destructive/10 hover:text-destructive"
            onClick={onClose}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      </div>
      <div className="p-2">
        <ResponsiveContainer width="100%" height={180}>
          {data.type === "area" ? (
            <ComposedChart
              data={data.points}
              margin={{ top: 10, right: 10, bottom: 5, left: -10 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                opacity={0.4}
              />
              <XAxis
                dataKey={data.xKey}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
                width={35}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted)/0.2)" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "11px",
                  padding: "6px 10px",
                }}
              />
              <Legend />
              <Area
                data={(data as any).areaPoints}
                dataKey="y"
                fill={color}
                fillOpacity={0.3}
                stroke="none"
              />
              <Line
                type="monotone"
                dataKey="y"
                stroke={color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
              />
            </ComposedChart>
          ) : data.type === "roots" ? (
            <ComposedChart
              data={data.points}
              margin={{ top: 10, right: 10, bottom: 5, left: -10 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                opacity={0.4}
              />
              <XAxis
                dataKey={data.xKey}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
                width={35}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted)/0.2)" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "11px",
                  padding: "6px 10px",
                }}
              />
              <ReferenceLine
                y={0}
                stroke="hsl(var(--border))"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="y"
                stroke={color}
                strokeWidth={2}
                dot={false}
              />
              {/* Render Roots as ReferenceDots or Scatter */}
              {/* Using Scatter for multiple roots is cleaner if supported in Composed, or map ReferenceDot */}
              {(data as any).roots.map((r: any, i: number) => (
                <ReferenceDot
                  key={i}
                  x={r.x}
                  y={r.y}
                  r={4}
                  fill="hsl(var(--destructive))"
                  stroke="none"
                />
              ))}
            </ComposedChart>
          ) : data.type === "bar" ? (
            <BarChart
              data={data.points}
              margin={{ top: 10, right: 10, bottom: 5, left: -10 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                opacity={0.4}
              />
              <XAxis
                dataKey={data.xKey}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
                width={35}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted)/0.2)" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "11px",
                  padding: "6px 10px",
                }}
              />
              <Legend />
              {data.yKeys.map((key: string, i: number) => (
                <Bar
                  key={key}
                  dataKey={key}
                  fill={COLORS[(colorIndex + i) % COLORS.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          ) : data.type === "scatter" ? (
            <ScatterChart margin={{ top: 10, right: 10, bottom: 5, left: -10 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                opacity={0.4}
              />
              <XAxis
                dataKey={data.xKey}
                type="number"
                name={data.xKey}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
              />
              <YAxis
                dataKey={data.yKeys[0]}
                type="number"
                name={data.yKeys[0]}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
                width={35}
              />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "11px",
                  padding: "6px 10px",
                }}
              />
              <Legend />
              {data.yKeys.map((key: string, i: number) => (
                <Scatter
                  key={key}
                  name={key}
                  data={data.points}
                  fill={COLORS[(colorIndex + i) % COLORS.length]}
                />
              ))}
            </ScatterChart>
          ) : (
            <LineChart
              data={data.points}
              margin={{ top: 10, right: 10, bottom: 5, left: -10 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                opacity={0.4}
              />
              <ReferenceLine
                x={0}
                stroke="hsl(var(--muted-foreground))"
                strokeOpacity={0.3}
              />
              <ReferenceLine
                y={0}
                stroke="hsl(var(--muted-foreground))"
                strokeOpacity={0.3}
              />
              <XAxis
                dataKey={data.xKey}
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                tickLine={false}
                axisLine={{ stroke: "hsl(var(--border))" }}
                width={35}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--popover))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "11px",
                  padding: "6px 10px",
                }}
                labelStyle={{
                  color: "hsl(var(--muted-foreground))",
                  marginBottom: 2,
                }}
              />
              <Legend />
              {data.yKeys.map((key: string, i: number) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  stroke={COLORS[(colorIndex + i) % COLORS.length]}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{
                    r: 4,
                    fill: COLORS[(colorIndex + i) % COLORS.length],
                    stroke: "hsl(var(--background))",
                    strokeWidth: 2,
                  }}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
