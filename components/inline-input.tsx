"use client"

import * as React from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Slider } from "@/components/ui/slider"

interface InlineInputProps {
  type: "checkbox" | "slider"
  value: any
  args: any[]
  onChange: (newValue: string) => void
}

export function InlineInput({ type, value, args, onChange }: InlineInputProps) {
  if (type === "checkbox") {
    const isChecked = !!value
    return (
      <span className="inline-flex items-center mx-1 px-1 bg-muted/50 rounded-md border border-border/50 h-6">
        <Checkbox 
          checked={isChecked} 
          onCheckedChange={(checked) => {
            onChange(`checkbox(${!!checked})`)
          }}
          className="w-3.5 h-3.5"
        />
      </span>
    )
  }

  if (type === "slider") {
    const min = Number(args[0]) || 0
    const max = Number(args[1]) || 100
    const current = Number(args[2] ?? args[0]) || 0

    return (
      <span className="inline-flex items-center mx-2 w-48 align-middle gap-2">
        <span className="text-[9px] font-mono text-muted-foreground/60 select-none tabular-nums">{min}</span>
        <Slider
          defaultValue={[current]}
          min={min}
          max={max}
          step={(max - min) / 100}
          onValueChange={(vals) => {
            onChange(`slider(${min}, ${max}, ${vals[0]})`)
          }}
          className="flex-1 min-w-0"
        />
        <span className="text-[9px] font-mono text-muted-foreground/60 select-none tabular-nums">{max}</span>
        <span className="ml-1 text-[10px] font-mono font-medium text-foreground tabular-nums min-w-[3ch] text-right">
            {Math.round(current)}
        </span>
      </span>
    )
  }

  return null
}
