"use client"

import { useSyncExternalStore } from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"

const subscribe = () => () => {}

/**
 * Light or dark. Until you choose, the page follows your system; once you
 * switch, your choice sticks (there's no "system" to cycle back through).
 */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const dark = mounted && resolvedTheme === "dark"
  return (
    <Button
      variant="ghost"
      size="icon"
      className="press min-h-11 min-w-11"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {/* Show where you'd go: the moon in light mode, the sun in dark. */}
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}
