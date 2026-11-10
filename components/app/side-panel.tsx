"use client"

import { BookOpen, LineChart, Variable, X } from "lucide-react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { formatValue } from "@/lib/notebook/format"
import { prettyName } from "@/lib/notebook/greek"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { IconButton } from "./icon-button"
import { ExampleBrowser } from "./example-browser"
import { FunctionGraph } from "./function-graph"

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
  onInsert: (code: string) => void
  onBackup: () => void
  notebookSource?: string
  graphFocus?: {name: string}
}

export function SidePanel({ tab, onTabChange, onClose, variables, functions, onInsert, onBackup, notebookSource, graphFocus }: Props) {
  return (
    <Tabs value={tab} onValueChange={(v) => onTabChange(v as PanelTab)} className="flex h-full flex-col gap-0 bg-card">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <TabsList className="h-11 flex-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="gap-1.5 text-foreground">
              <Icon />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <IconButton label="Close panel" className="size-11" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <TabsContent value="values">
          <Values variables={variables} functions={functions} />
        </TabsContent>
        <TabsContent value="graph">
          <FunctionGraph functions={functions} variables={variables} source={notebookSource} focus={graphFocus} />
        </TabsContent>
        <TabsContent value="cheatsheet">
          <ExampleBrowser onInsert={onInsert} onGraph={() => onTabChange("graph")} onBackup={onBackup} variables={variables} functions={functions} />
        </TabsContent>
      </div>
    </Tabs>
  )
}

function Values({
  variables,
  functions,
}: {
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
}) {
  const vars = Object.entries(variables)
  const fns = Object.values(functions)
  if (vars.length === 0 && fns.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Values you define show up here. Try <code className="font-mono text-foreground">x = 5</code>.
      </p>
    )
  }
  return (
    <div className="space-y-6">
      {vars.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Variables</h3>
          <dl className="divide-y rounded-xl border bg-paper">
            {vars.map(([name, value]) => (
              <div key={name} className="flex items-baseline justify-between gap-4 px-3 py-2 font-mono text-sm">
                <dt className="truncate font-semibold text-[color:var(--var-ink)]">{prettyName(name)}</dt>
                <dd className="truncate text-right tabular-nums">{formatValue(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {fns.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Functions</h3>
          <ul className="divide-y rounded-xl border bg-paper">
            {fns.map((f) => (
              <li key={f.name} className="truncate px-3 py-2 font-mono text-sm">
                <span className="font-semibold text-[color:var(--fn-ink)]">{f.name}</span>({f.params.join(", ")}) = {f.body}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
