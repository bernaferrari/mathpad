import { ScrollArea } from "@/components/ui/scroll-area"
import { Badge } from "@/components/ui/badge"
import { Hash, List } from "lucide-react"

interface VariablePanelProps {
  variables: Record<string, number | number[]>
}

export function VariablePanel({ variables }: VariablePanelProps) {
  const entries = Object.entries(variables)
  const numbers = entries.filter(([, v]) => typeof v === "number")
  const arrays = entries.filter(([, v]) => Array.isArray(v))

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-center p-6">
        <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
          <Hash className="h-5 w-5 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">No variables yet</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Try: <code className="px-1 py-0.5 rounded bg-muted">x = 5</code>
        </p>
      </div>
    )
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-4">
        {/* Numbers */}
        {numbers.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              <Hash className="h-3 w-3" />
              <span>Numbers</span>
              <Badge variant="secondary" className="ml-auto text-[10px] px-1.5">
                {numbers.length}
              </Badge>
            </div>
            <div className="space-y-1">
              {numbers.map(([name, value]) => (
                <div
                  key={name}
                  className="group flex items-center justify-between px-3 py-2 rounded-lg bg-muted/40 hover:bg-muted/70 transition-colors"
                >
                  <span className="font-mono text-sm font-medium text-foreground">{name}</span>
                  <span className="font-mono text-sm text-primary font-semibold tabular-nums">
                    {typeof value === "number" && Math.abs(value) >= 1000
                      ? value.toLocaleString("en-US", { maximumFractionDigits: 4 })
                      : value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Arrays */}
        {arrays.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              <List className="h-3 w-3" />
              <span>Arrays</span>
              <Badge variant="secondary" className="ml-auto text-[10px] px-1.5">
                {arrays.length}
              </Badge>
            </div>
            <div className="space-y-1">
              {arrays.map(([name, value]) => {
                const arr = value as number[]
                const preview =
                  arr.length > 5
                    ? `[${arr.slice(0, 3).join(", ")}, ..., ${arr[arr.length - 1]}]`
                    : `[${arr.join(", ")}]`
                return (
                  <div
                    key={name}
                    className="group flex flex-col gap-1 px-3 py-2 rounded-lg bg-muted/40 hover:bg-muted/70 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-medium text-foreground">{name}</span>
                      <Badge variant="outline" className="text-[10px] px-1.5">
                        {arr.length} items
                      </Badge>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground truncate">{preview}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  )
}
