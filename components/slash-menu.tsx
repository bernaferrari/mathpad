"use client"

import React, { useEffect, useState, useCallback } from "react"
import { Calculator, Table, TrendingUp, CheckSquare, Type, Hash, Sigma } from "lucide-react"
import { cn } from "@/lib/utils"

interface SlashMenuItem {
  title: string
  description: string
  icon: any
  command: (editor: any, range: any) => void
}

const ITEMS: SlashMenuItem[] = [
  {
    title: "Square Root",
    description: "Insert √() function",
    icon: Sigma,
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("√()").moveTextCursor(-1).run()
    },
  },
  {
    title: "Fraction",
    description: "Insert a/b template",
    icon: Hash,
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("( ) / ( )").moveTextCursor(-4).run()
    },
  },
  {
    title: "Plot",
    description: "Insert plot(data, x, y)",
    icon: TrendingUp,
    iconColor: "text-blue-500",
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("plot(data, \"x\", \"y\")").run()
    },
  },
  {
    title: "Table",
    description: "Insert data array",
    icon: Table,
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("data = [\n  { x: 1, y: 10 },\n  { x: 2, y: 20 }\n]").run()
    },
  },
  {
    title: "Slider",
    description: "Interactive number slider",
    icon: TrendingUp,
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("val = slider(0, 100, 50)").run()
    },
  },
  {
    title: "Checkbox",
    description: "Toggle boolean value",
    icon: CheckSquare,
    command: (editor: any, range: any) => {
      editor.chain().focus().deleteRange(range).insertContent("enabled = checkbox(true)").run()
    },
  },
] as any

export function SlashMenu({ editor, range }: { editor: any; range: any }) {
  const [selectedIndex, setSelectedIndex] = useState(0)

  const selectItem = useCallback((index: number) => {
    const item = ITEMS[index]
    if (item) {
      item.command(editor, range)
    }
  }, [editor, range])

  useEffect(() => {
    const navigationHandler = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        e.preventDefault()
        setSelectedIndex((s) => (s + ITEMS.length - 1) % ITEMS.length)
        return true
      }
      if (e.key === "ArrowDown") {
        e.preventDefault()
        setSelectedIndex((s) => (s + 1) % ITEMS.length)
        return true
      }
      if (e.key === "Enter") {
        e.preventDefault()
        selectItem(selectedIndex)
        return true
      }
      return false
    }

    window.addEventListener("keydown", navigationHandler, true)
    return () => window.removeEventListener("keydown", navigationHandler, true)
  }, [selectedIndex, selectItem])

  return (
    <div className="z-50 min-w-[200px] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
      <div className="px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
        Commands
      </div>
      {ITEMS.map((item: any, index: number) => (
        <button
          key={index}
          onClick={() => selectItem(index)}
          className={cn(
            "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors",
            selectedIndex === index ? "bg-accent text-accent-foreground" : "hover:bg-muted"
          )}
        >
          <div className={cn("flex h-6 w-6 items-center justify-center rounded border border-border bg-background", item.iconColor)}>
            <item.icon className="h-3.5 w-3.5" />
          </div>
          <div className="flex flex-col">
            <span className="font-medium">{item.title}</span>
            <span className="text-[10px] text-muted-foreground">{item.description}</span>
          </div>
        </button>
      ))}
    </div>
  )
}
