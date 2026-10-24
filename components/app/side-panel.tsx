"use client"

import { BookOpen, LineChart, Variable, X } from "lucide-react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { CHEATSHEET } from "@/lib/notebook/cheatsheet"
import { formatValue } from "@/lib/notebook/format"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { FunctionGraph } from "./function-graph"

export type PanelTab = "values" | "graph" | "cheatsheet"

const TABS: { id: PanelTab; label: string; icon: typeof Variable }[] = [
  { id: "values", label: "Values", icon: Variable },
  { id: "graph", label: "Graph", icon: LineChart },
  { id: "cheatsheet", label: "Cheatsheet", icon: BookOpen },
]

interface Props {
  tab: PanelTab
  onTabChange: (tab: PanelTab) => void
  onClose: () => void
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
  onInsert: (code: string) => void
}

export function SidePanel({ tab, onTabChange, onClose, variables, functions, onInsert }: Props) {
  return (
    <aside className="flex h-full flex-col bg-card" aria-label="Side panel">
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <div role="tablist" className="flex flex-1 gap-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={cn(
                "press flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground",
                "hover:text-foreground",
                tab === id && "bg-secondary text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="press size-8" onClick={onClose} aria-label="Close panel">
          <X className="size-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "values" && <Values variables={variables} functions={functions} />}
        {tab === "graph" && <FunctionGraph functions={functions} variables={variables} />}
        {tab === "cheatsheet" && <Cheatsheet onInsert={onInsert} />}
      </div>
    </aside>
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
                <dt className="truncate font-semibold text-[color:var(--var-ink)]">{name}</dt>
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

function Cheatsheet({ onInsert }: { onInsert: (code: string) => void }) {
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Click any example to add it to your notebook.</p>
      {CHEATSHEET.map((section) => (
        <section key={section.title}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{section.title}</h3>
          <ul className="space-y-1.5">
            {section.examples.map((ex) => (
              <li key={ex.code}>
                <button
                  onClick={() => onInsert(ex.code)}
                  className="press group w-full rounded-xl border bg-paper px-3 py-2 text-left hover:border-primary/40"
                >
                  <pre className="whitespace-pre-wrap font-mono text-[13px] leading-5 text-ink">{ex.code}</pre>
                  <span className="mt-1 block text-xs text-muted-foreground group-hover:text-foreground">{ex.note}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
