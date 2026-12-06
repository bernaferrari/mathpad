"use client"

import { useRef, type MouseEvent, type PointerEvent } from "react"

/**
 * Press handlers for controls that must not steal focus from the editor
 * (math keys, suggestions). On iOS, preventing pointerdown also cancels the
 * click, so act on pointerup — unless the finger moved (a swipe/scroll).
 * Keyboard activation (click with detail 0) still works.
 */
export function useTap() {
  const start = useRef<{ x: number; y: number; target: EventTarget; pointerId: number } | null>(null)
  return (action: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      start.current = { x: e.clientX, y: e.clientY, target: e.currentTarget, pointerId: e.pointerId }
    },
    onPointerUp: (e: PointerEvent) => {
      const s = start.current
      start.current = null
      if (s && s.target === e.currentTarget && s.pointerId === e.pointerId && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 10) action()
    },
    onPointerCancel: () => {
      start.current = null
    },
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) action()
    },
  })
}
