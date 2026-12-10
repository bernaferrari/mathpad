"use client"

import { useEffect, useRef } from "react"

interface Shortcuts {
  onCommands: () => void
  onPrint: () => void
  onToggleNav: () => void
}

/** ⌘K opens commands, ⌘P prints with the work shown, ⌘\ shows or hides the notebook list. */
export function useAppShortcuts(shortcuts: Shortcuts) {
  // The listener is registered once and always calls the latest handlers.
  const latest = useRef(shortcuts)
  useEffect(() => {
    latest.current = shortcuts
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === "k") {
        e.preventDefault()
        latest.current.onCommands()
      } else if (key === "p") {
        e.preventDefault()
        latest.current.onPrint()
      } else if (e.key === "\\") {
        e.preventDefault()
        latest.current.onToggleNav()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
