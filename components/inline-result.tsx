"use client";

import * as React from "react";
import {
  Copy,
  Table as TableIcon,
  LineChart as ChartIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Lightbulb,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { EvaluationResult } from "@/lib/calculator";
import { cn } from "@/lib/utils";

interface InlineResultProps {
  result: EvaluationResult;
  expression: string;
  onGraphRequest?: () => void;
}

export function InlineResult({
  result,
  expression,
  onGraphRequest,
}: InlineResultProps) {
  const [copied, setCopied] = React.useState(false);
  const [showSteps, setShowSteps] = React.useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(String(result.value));
    setCopied(true);
    setTimeout(() => setCopied(false), 1000);
  };

  const hasSteps = result.steps && result.steps.length > 0;

  // --- PLOT VIEW ---
  if (result.type === "plot") {
    const { data, xKey, yKeys, chartType } = result.value as any;
    const colors = [
      "var(--primary)",
      "#10b981",
      "#f59e0b",
      "#ef4444",
      "#8b5cf6",
    ];

    return (
      <div className="inline-block align-top my-2 p-3 bg-card border border-border rounded-xl shadow-sm min-w-[300px] max-w-[500px]">
        <div className="flex items-center justify-between mb-2 pb-2 border-b border-border/50">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
            <ChartIcon className="w-3 h-3" />
            Plot
          </span>
          <span className="text-[10px] text-muted-foreground">
            {data.length} points
          </span>
        </div>
        <div className="h-[150px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "bar" ? (
              <BarChart
                data={data}
                margin={{ top: 5, right: 5, bottom: 5, left: -20 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  opacity={0.4}
                />
                <XAxis
                  dataKey={xKey}
                  stroke="var(--muted-foreground)"
                  tick={{ fontSize: 9 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="var(--muted-foreground)"
                  tick={{ fontSize: 9 }}
                  tickLine={false}
                  axisLine={false}
                  width={30}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                {yKeys.map((key: string, i: number) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    fill={colors[i % colors.length]}
                    radius={[2, 2, 0, 0]}
                  />
                ))}
              </BarChart>
            ) : (
              <LineChart
                data={data}
                margin={{ top: 5, right: 5, bottom: 5, left: -20 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  opacity={0.4}
                />
                <XAxis
                  dataKey={xKey}
                  stroke="var(--muted-foreground)"
                  tick={{ fontSize: 9 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="var(--muted-foreground)"
                  tick={{ fontSize: 9 }}
                  tickLine={false}
                  axisLine={false}
                  width={30}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                {yKeys.map((key: string, i: number) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={colors[i % colors.length]}
                    strokeWidth={2}
                    dot={false}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  // --- TABLE VIEW ---
  if (result.type === "table") {
    const data = result.value as Record<string, any>[];
    if (data.length === 0)
      return <span className="text-muted-foreground italic">Empty table</span>;

    const keys = Object.keys(data[0]);

    return (
      <div className="inline-block align-top my-2 border border-border rounded-xl shadow-sm bg-card overflow-hidden max-w-[600px]">
        <div className="flex items-center justify-between px-3 py-2 bg-muted/30 border-b border-border/50">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
            <TableIcon className="w-3 h-3" />
            Table ({data.length})
          </span>
        </div>
        <ScrollArea className="max-h-[200px]">
          <Table>
            <TableHeader className="bg-muted/10 sticky top-0 z-10">
              <TableRow className="hover:bg-transparent">
                {keys.map((k) => (
                  <TableHead
                    key={k}
                    className="h-7 text-[10px] font-bold px-3 py-1"
                  >
                    {k}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row, i) => (
                <TableRow
                  key={i}
                  className="hover:bg-muted/20 border-b-border/30 last:border-0"
                >
                  {keys.map((k) => (
                    <TableCell
                      key={k}
                      className="h-7 text-xs px-3 py-1 font-mono text-muted-foreground/90"
                    >
                      {String(row[k])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      </div>
    );
  }

  // --- MATRIX / TENSOR VIEW ---
  if (result.type === "array" && Array.isArray(result.value[0])) {
    const matrix = result.value as any[][];
    const rows = matrix.slice(0, 6);
    const hasMoreRows = matrix.length > 6;

    return (
      <div className="inline-flex items-center align-middle my-1 mx-2 px-3 py-2 bg-card border border-border rounded-lg shadow-sm font-mono relative group/matrix">
        <div className="absolute left-0 top-0 bottom-0 w-1.5 border-l-2 border-t-2 border-b-2 border-primary/40 rounded-l-sm" />
        <div className="flex flex-col gap-1.5">
          {rows.map((row, i) => (
            <div key={i} className="flex gap-3 justify-center">
              {row.slice(0, 6).map((val: any, j: number) => (
                <span
                  key={j}
                  className="text-[11px] min-w-[2ch] text-center tabular-nums text-foreground/90 font-medium"
                >
                  {typeof val === "number"
                    ? Number(val.toFixed(2))
                    : String(val)}
                </span>
              ))}
              {row.length > 6 && (
                <span className="text-[10px] text-muted-foreground/50">
                  ...
                </span>
              )}
            </div>
          ))}
          {hasMoreRows && (
            <div className="text-center text-[10px] text-muted-foreground/50 leading-none">
              ⋮
            </div>
          )}
        </div>
        <div className="absolute right-0 top-0 bottom-0 w-1.5 border-r-2 border-t-2 border-b-2 border-primary/40 rounded-r-sm" />

        {/* Copy button overlay */}
        <button
          onClick={handleCopy}
          className="absolute -right-6 top-1/2 -translate-y-1/2 opacity-0 group-hover/matrix:opacity-100 transition-opacity p-1"
        >
          {copied ? (
            <Check className="w-3 h-3 text-green-500" />
          ) : (
            <Copy className="w-3 h-3 text-muted-foreground" />
          )}
        </button>
      </div>
    );
  }

  // --- OBJECT INSPECTOR ---
  if (result.type === "object") {
    const obj = result.value;
    return (
      <div className="inline-flex flex-col align-top my-1 p-2 bg-card border border-border rounded-lg shadow-sm min-w-[120px] max-w-[300px]">
        <div className="flex items-center gap-1.5 mb-1 text-[10px] font-mono text-muted-foreground uppercase tracking-tighter border-b border-border/30 pb-1">
          <Copy className="w-2.5 h-2.5" />
          Object
        </div>
        <div className="space-y-1">
          {Object.entries(obj)
            .slice(0, 5)
            .map(([k, v]) => (
              <div
                key={k}
                className="flex items-baseline gap-2 text-[11px] font-mono"
              >
                <span className="text-primary font-bold">{k}:</span>
                <span className="text-muted-foreground truncate">
                  {JSON.stringify(v)}
                </span>
              </div>
            ))}
          {Object.keys(obj).length > 5 && (
            <div className="text-[10px] text-muted-foreground italic">
              + {Object.keys(obj).length - 5} more...
            </div>
          )}
        </div>
      </div>
    );
  }

  let displayValue = String(result.value);

  // --- COMPLEX / QUANTITY FORMATTING ---
  if (result.type === "complex") {
    const { re, im } = result.value;
    const sign = im >= 0 ? "+" : "-";
    displayValue = `${re} ${sign} ${Math.abs(im)}i`;
  } else if (result.type === "quantity") {
    displayValue = `${result.value.val} ${result.value.unit}`;
  }

  // --- SPARKLINE / ARRAY VIEW ---
  if (result.type === "array") {
    const arr = result.value as any[];
    const isNumeric = arr.length > 0 && arr.every((n) => typeof n === "number");

    if (isNumeric && arr.length > 3) {
      const data = arr.map((val, i) => ({ i, val }));
      return (
        <div className="inline-flex items-center gap-2 ml-1 group bg-card border border-border rounded-lg px-2 py-1 shadow-sm">
          <div className="h-[24px] w-[80px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <Line
                  type="monotone"
                  dataKey="val"
                  stroke="var(--primary)"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <span className="text-xs font-mono text-muted-foreground mr-1">
            [{arr.length}]
          </span>
          <button
            onClick={handleCopy}
            className="opacity-0 group-hover:opacity-100 transition-opacity"
          >
            {copied ? (
              <Check className="w-3 h-3 text-green-500" />
            ) : (
              <Copy className="w-3 h-3 text-muted-foreground" />
            )}
          </button>
          {/* Expand button could go here to show full plot */}
          {onGraphRequest && (
            <button
              onClick={() => onGraphRequest()}
              className="opacity-0 group-hover:opacity-100 transition-opacity hover:text-primary"
              title="Open Graph"
            >
              <ChartIcon className="w-3 h-3" />
            </button>
          )}
        </div>
      );
    }

    displayValue = `[${arr.length} items]`;
    if (arr.length < 10) displayValue = `[${arr.join(", ")}]`;
  } else if (result.type === "number") {
    // Pretty format numbers
    const num = result.value as number;
    if (Math.abs(num) < 1e-6 && num !== 0) displayValue = num.toExponential(4);
    else
      displayValue = num.toLocaleString("en-US", { maximumFractionDigits: 6 });
  } else if (result.type === "dataframe") {
    displayValue = "[DataFrame]";
  }

  return (
    <span className="inline-flex flex-col items-start align-top ml-1">
      <span className="inline-flex items-center gap-1.5 group animate-in slide-in-from-left-1 fade-in duration-300">
        <span
          className={cn(
            "calca-result cursor-default transition-all duration-200 px-1.5 py-0.5 rounded-md text-sm font-medium shadow-sm border",
            result.type === "boolean" &&
              "bg-secondary text-secondary-foreground border-secondary-foreground/20",
            result.type === "string" &&
              "bg-accent text-accent-foreground border-accent-foreground/20 italic",
            (result.type === "complex" || result.type === "quantity") &&
              "bg-orange-500/10 text-orange-600 border-orange-500/20 font-serif",
            // Default Number styling
            result.type === "number" &&
              "bg-primary/10 text-primary border-primary/20",
          )}
        >
          {displayValue}
        </span>

        {/* Action Buttons */}
        <button
          onClick={handleCopy}
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity p-0.5 rounded hover:bg-muted text-muted-foreground"
          title="Copy"
        >
          {copied ? (
            <Check className="w-3 h-3 text-green-500" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>

        {hasSteps && (
          <Collapsible open={showSteps} onOpenChange={setShowSteps}>
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-1 text-[10px] uppercase font-bold text-muted-foreground hover:text-primary transition-colors ml-1">
                {showSteps ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                Show Steps
              </button>
            </CollapsibleTrigger>
          </Collapsible>
        )}
      </span>

      {hasSteps && showSteps && (
        <div className="mt-2 w-full max-w-[400px] border border-border rounded-lg bg-muted/20 p-3 shadow-sm animate-in slide-in-from-top-1 fade-in duration-200">
          <div className="flex items-center gap-2 mb-2 text-xs font-semibold text-primary">
            <Lightbulb className="w-3 h-3" />
            <span>Step-by-Step Solution</span>
          </div>
          <div className="space-y-2">
            {result.steps!.map((step, i) => (
              <div key={i} className="flex gap-3 text-xs">
                <span className="text-muted-foreground font-mono select-none w-4 text-right">
                  {i + 1}.
                </span>
                <div className="flex flex-col">
                  <span className="font-mono font-medium text-foreground">
                    {step.latex}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {step.description}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}
