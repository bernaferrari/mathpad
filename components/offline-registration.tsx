"use client"

import { useEffect } from "react"

/**
 * Registers the offline worker from any page — the landing page included — so
 * a visitor who never opens the notebook still has everything cached for an
 * offline visit later. Production only: dev assets change constantly.
 */
export function OfflineRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/offline-worker.js", { scope: "/", updateViaCache: "none" }).catch(() => {})
    }
  }, [])
  return null
}
