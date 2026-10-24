"use client"

import { useRef, type MouseEvent, type PointerEvent } from "react"

/**
 * Press handlers for controls that must not steal focus from the editor
 * (math keys, suggestions). On iOS, preventing pointerdown also cancels the
 * click, so act on pointerup — unless the finger moved (a swipe/scroll).
 * Keyboard activation (click with detail 0) still works.
 */
export function useTap() {
  const start = useRef<{ x: number; y: number } | null>(null)
  return (action: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault()
      start.current = { x: e.clientX, y: e.clientY }
    },
    onPointerUp: (e: PointerEvent) => {
      const s = start.current
      start.current = null
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 10) action()
    },
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) action()
    },
  })
}
