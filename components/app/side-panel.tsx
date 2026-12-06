"use client"

import { useEffect, useState } from "react"
import { BookOpen, Check, Copy, LineChart, Variable, X } from "lucide-react"
import { toast } from "sonner"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import type { PlotPayload } from "@/lib/notebook/plot-types"
import { formatValue, formatValueForCopy } from "@/lib/notebook/format"
import { MathName } from "./math-name"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { IconButton } from "./icon-button"
import { ExampleBrowser } from "./example-browser"
import { FunctionGraph } from "./function-graph"
import { typesetAnswer, typesetStep } from "@/lib/notebook/mathml"
import { getNumberStyle } from "@/lib/notebook/locale"

export type PanelTab = "values" | "graph" | "cheatsheet"

const TABS: { id: PanelTab; label: string; icon: typeof Variable }[] = [
  { id: "values", label: "Values", icon: Variable },
  { id: "graph", label: "Graph", icon: LineChart },
  { id: "cheatsheet", label: "Examples", icon: BookOpen },
]

interface Props {
  tab: PanelTab
  onTabChange: (tab: PanelTab) => void
  onClose: () => void
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  /** Descriptions written as comments on definition lines. */
  notes?: import("@/lib/notebook/lines").NotebookSnapshot["notes"]
  onInsert: (code: string) => void
  onInsertText?: (text: string, caretOffset?: number) => void
  onHighlightSymbol?: (name: string | null) => void
  onFocusSymbol?: (name: string, kind: "variables" | "functions") => void
  onBackup: () => void
  notebookSource?: string
  graphFocus?: import("@/lib/math/notebook.worker").GraphFocus
  plots?: PlotPayload[]
}

export function SidePanel({
  tab,
  onTabChange,
  onClose,
  variables,
  functions,
  notes,
  onInsert,
  onInsertText,
  onHighlightSymbol,
  onFocusSymbol,
  onBackup,
  notebookSource,
  graphFocus,
  plots,
}: Props) {
  useEffect(() => {
    if (tab !== "values") onHighlightSymbol?.(null)
  }, [tab, onHighlightSymbol])

  useEffect(() => () => onHighlightSymbol?.(null), [onHighlightSymbol])

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        if (v === "values" || v === "graph" || v === "cheatsheet") onTabChange(v)
      }}
      className="flex h-full flex-col gap-0 bg-card"
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 px-3">
        <TabsList aria-label="Notebook tools" className="h-9 min-w-0 flex-1 bg-muted/80 p-0.5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="gap-1.5 text-[13px] data-active:bg-paper">
              <Icon aria-hidden className="size-3.5 max-[380px]:hidden" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <IconButton
          label="Close panel"
          className="size-9 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onClose}
        >
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <TabsContent value="values">
          <Values
            variables={variables}
            functions={functions}
            notes={notes}
            onHighlight={onHighlightSymbol}
            onFocus={onFocusSymbol}
          />
        </TabsContent>
        <TabsContent value="graph">
          <FunctionGraph
            functions={functions}
            variables={variables}
            source={notebookSource}
            focus={graphFocus}
            plots={plots}
          />
        </TabsContent>
        <TabsContent value="cheatsheet">
          <ExampleBrowser
            onInsertText={onInsertText}
            onInsert={onInsert}
            onGraph={() => onTabChange("graph")}
            onBackup={onBackup}
            variables={variables}
            functions={functions}
          />
        </TabsContent>
      </div>
    </Tabs>
  )
}

function Values({
  variables,
  functions,
  notes,
  onHighlight,
  onFocus,
}: {
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  notes?: import("@/lib/notebook/lines").NotebookSnapshot["notes"]
  onHighlight?: (name: string | null) => void
  onFocus?: (name: string, kind: "variables" | "functions") => void
}) {
  const vars = Object.entries(variables)
  const fns = Object.values(functions)
  if (vars.length === 0 && fns.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-paper/50 p-5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">No named values yet</p>
        <p className="mt-1 leading-relaxed">
          Values you define appear here as you write. Try{" "}
          <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[13px] text-foreground">x = 5</code>.
        </p>
      </div>
    )
  }
  return (
    <div className="space-y-5">
      {vars.length > 0 && (
        <section>
          <h2 className="mb-2 px-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Variables
          </h2>
          <ul
            className="divide-y divide-border/60 overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)"
            onMouseLeave={() => onHighlight?.(null)}
          >
            {vars.map(([name, value]) => (
              <li key={name} className="group/value relative">
                <button
                  type="button"
                  onMouseEnter={() => onHighlight?.(name)}
                  onFocus={() => onHighlight?.(name)}
                  onBlur={() => onHighlight?.(null)}
                  onClick={() => onFocus?.(name, "variables")}
                  title={`Jump to ${name}`}
                  className="flex w-full items-center justify-between gap-4 py-2.5 pl-3.5 pr-10 text-left text-[13.5px] transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
                >
                  <span className="flex min-w-0 items-baseline gap-2">
                    <MathName name={name} className="shrink-0" />
                    {notes?.variables[name] && (
                      <span className="truncate text-[12.5px] text-muted-foreground">{notes.variables[name]}</span>
                    )}
                  </span>
                  <ValueText value={value} />
                </button>
                <CopyValue name={name} value={value} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {fns.length > 0 && (
        <section>
          <h2 className="mb-2 px-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Functions
          </h2>
          <ul
            className="divide-y divide-border/60 overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)"
            onMouseLeave={() => onHighlight?.(null)}
          >
            {fns.map((f) => (
              <li key={f.name}>
                <button
                  type="button"
                  onMouseEnter={() => onHighlight?.(f.name)}
                  onFocus={() => onHighlight?.(f.name)}
                  onBlur={() => onHighlight?.(null)}
                  onClick={() => onFocus?.(f.name, "functions")}
                  title={`Jump to ${f.name}`}
                  className="block w-full px-3.5 py-2.5 text-left font-mono text-[13.5px] text-foreground transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none [overflow-wrap:anywhere]"
                >
                  <FunctionText name={f.name} params={f.params} body={f.body} />
                  {notes?.functions[f.name.toLowerCase()] && (
                    <span className="mt-0.5 block truncate font-sans text-[12.5px] text-muted-foreground">
                      {notes?.functions[f.name.toLowerCase()]}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
        <span className="pointer-coarse:hidden">Hover a name to see where it’s used · click to jump to it.</span>
        <span className="hidden pointer-coarse:inline">Tap a name to jump to where it’s defined.</span> Describe a value
        with a comment on its line: <code className="font-mono">v = 20 m/s // launch speed</code>.
      </p>
    </div>
  )
}

function CopyValue({ name, value }: { name: string; value: unknown }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={`Copy ${name}`}
      title={`Copy ${name}`}
      onClick={async () => {
        let text: string
        try {
          text = formatValueForCopy(value)
        } catch (error) {
          toast.error("Couldn’t copy this value", { description: error instanceof Error ? error.message : undefined })
          return
        }
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        } catch {
          toast.error("Couldn’t copy", { description: "Check your browser’s clipboard permission and try again." })
        }
      }}
      className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-[opacity,background-color] hover:bg-accent hover:text-foreground focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/value:opacity-100"
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  )
}

/** A value as the notebook shows it: matrices as matrices, the rest as text. */
function ValueText({ value }: { value: unknown }) {
  const text = formatValue(value)
  const matrix = typesetAnswer(
    value,
    text,
    { decimal: getNumberStyle().decimal, variables: new Set(), functions: new Set() },
    (entry) => formatValue(entry),
  )
  if (matrix && Array.isArray(value)) {
    return (
      <span
        aria-label={text}
        className="np-answer-math min-w-0 text-right text-foreground"
        dangerouslySetInnerHTML={{ __html: `<math>${matrix}</math>` }}
      />
    )
  }
  return (
    <span className="min-w-0 text-right font-sans text-[13.5px] font-medium text-foreground tabular-nums [overflow-wrap:anywhere]">
      {text}
    </span>
  )
}

/** `f(x) = x² − 5x + 6` in the notebook's notation, or its source when it can't be drawn. */
function FunctionText({ name, params, body }: { name: string; params: string[]; body: string }) {
  const source = `${name}(${params.join(", ")}) = ${body}`
  const ml = body.includes("\n")
    ? null
    : typesetStep(source, { decimal: getNumberStyle().decimal, variables: new Set(), functions: new Set([name]) })
  if (!ml) {
    return (
      <>
        <MathName name={name} params={params} /> <span className="text-muted-foreground">=</span> {body}
      </>
    )
  }
  return (
    <span
      aria-label={source}
      className="np-typeset np-answer-math !p-0 font-sans"
      dangerouslySetInnerHTML={{ __html: `<math>${ml}</math>` }}
    />
  )
}
