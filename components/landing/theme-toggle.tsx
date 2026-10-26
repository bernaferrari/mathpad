"use client"

import {useEffect, useState} from "react"
import { Monitor, Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const choice = mounted ? theme ?? "system" : "system"
  return (
    <Button
      variant="ghost"
      size="icon"
      className="press min-h-11 min-w-11"
      aria-label={`Theme: ${choice}. Switch to ${choice === "system" ? "light" : choice === "light" ? "dark" : "system"}`}
      onClick={() => setTheme(choice === "system" ? "light" : choice === "light" ? "dark" : "system")}
    >
      {choice === "system" ? <Monitor className="size-4" /> : choice === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />}
    </Button>
  )
}
