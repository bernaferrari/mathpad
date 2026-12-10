"use client"

import { useEffect, useState } from "react"

const NAV_PINNED_KEY = "mathpad:notebook-list-pinned"

/** Whether the notebook list is pinned beside the page, remembered per device. */
export function usePinnedNav() {
  const [navPinned, setNavPinned] = useState(false)
  useEffect(() => {
    try {
      if (localStorage.getItem(NAV_PINNED_KEY) === "1") queueMicrotask(() => setNavPinned(true))
    } catch {
      /* storage blocked: stay floating */
    }
  }, [])
  const pin = (pinned: boolean) => {
    setNavPinned(pinned)
    try {
      localStorage.setItem(NAV_PINNED_KEY, pinned ? "1" : "0")
    } catch {
      /* only this tab remembers */
    }
  }
  return [navPinned, pin] as const
}
