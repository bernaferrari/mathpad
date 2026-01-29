"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { Trash2 } from "lucide-react"
import { getLogs, clearLogs } from "@/lib/calculator"
import { useEffect, useState } from "react"

export function LogPanel() {
  const [logs, setLogs] = useState<string[]>([])

  useEffect(() => {
    const interval = setInterval(() => {
      setLogs(getLogs())
    }, 500)
    return () => clearInterval(interval)
  }, [])

  const handleClear = () => {
    clearLogs()
    setLogs([])
  }

  if (logs.length === 0) {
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
            <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          </svg>
        </div>
        <p className="text-sm text-muted-foreground">No logs yet</p>
        <p className="text-xs text-muted-foreground/70 mt-1">Calculations will appear here</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-2 border-b">
        <span className="text-xs text-muted-foreground">{logs.length} entries</span>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={handleClear}>
          <Trash2 className="h-3 w-3 mr-1" />
          Clear
        </Button>
      </div>
      <ScrollArea className="flex-1">
        <div className="p-2 space-y-1">
          {logs.map((log, idx) => (
            <div key={idx} className="px-2 py-1 text-xs font-mono text-muted-foreground rounded bg-muted/30">
              {log}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}
