"use client"

import type { RefObject } from "react"
import dynamic from "next/dynamic"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import type { GraphFocus } from "@/lib/math/notebook.worker"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { GraphSkeleton } from "@/components/app/graph-frame"

const FunctionGraph = dynamic(() => import("@/components/app/function-graph").then((m) => m.FunctionGraph), {
  ssr: false,
  loading: () => <GraphSkeleton />,
})

export interface GraphDialogState {
  functions: Record<string, CustomFunctionDefinition>
  variables: Record<string, unknown>
  source: string
  focus: GraphFocus
}

export function LiveNotebookGraphDialog({
  open,
  onOpenChange,
  graph,
  sparkToRestore,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  graph: GraphDialogState | null
  sparkToRestore: RefObject<HTMLElement | null>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"
        initialFocus={() =>
          document.querySelector<HTMLElement>('[data-slot="dialog-content"] [data-slot="dialog-close"]')
        }
        finalFocus={() => (sparkToRestore.current?.isConnected ? sparkToRestore.current : undefined)}
      >
        <DialogTitle>Graph of {graph?.focus.definition.name ?? "function"}</DialogTitle>
        {open && graph && (
          <FunctionGraph
            functions={graph.functions}
            variables={graph.variables}
            source={graph.source}
            focus={graph.focus}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
