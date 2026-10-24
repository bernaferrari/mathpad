"use client"

import { MousePointerClick, MoveHorizontal } from "lucide-react"
import { NotebookEditor } from "@/components/editor/notebook-editor"

const DEMO = `# Pizza night
pizzas = 3
slices = pizzas * 8 =>
friends = 5
each = slices / friends =>

price = 14.50
cost = pizzas * price =>
cost / friends =>`

/** A real, editable notebook — nothing is saved. */
export function LiveDemo() {
  return (
    <div className="relative">
      <div className="np-sheet rounded-2xl border px-6 py-7 shadow-[0_1px_0_var(--border),0_30px_80px_-40px_oklch(0.3_0.08_262/45%)] sm:px-10 sm:py-9">
        <NotebookEditor compact docKey="demo" initialText={DEMO} onChange={() => {}} onEvaluate={() => {}} />
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <MoveHorizontal className="size-4 text-[color:var(--num-ink)]" />
          Drag an underlined number
        </span>
        <span className="flex items-center gap-1.5">
          <MousePointerClick className="size-4 text-[color:var(--highlight-ink)]" />
          Click a yellow answer to see the work
        </span>
      </div>
    </div>
  )
}
