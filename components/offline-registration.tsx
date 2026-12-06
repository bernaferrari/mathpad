"use client"

import { useEffect } from "react"

/**
 * Registers the offline worker from any page — the landing page included — so
 * a visitor who never opens the notebook still has everything cached for an
 * offline visit later. Production only: dev assets change constantly.
 */
export function OfflineRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return
    // Let the browser's natural service-worker lifecycle activate updated
    // workers once all controlled tabs close or navigate cleanly — never force
    // SKIP_WAITING from one tab or reload live editing tabs mid-keystroke.
    void navigator.serviceWorker.register("/offline-worker.js", { scope: "/", updateViaCache: "none" }).catch(() => {})
  }, [])
  return null
}
