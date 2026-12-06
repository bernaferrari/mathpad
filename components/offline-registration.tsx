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
    let activeReg: ServiceWorkerRegistration | undefined
    const activateWaiting = () => {
      if (document.visibilityState === "hidden" && activeReg?.waiting) {
        activeReg.waiting.postMessage({ type: "SKIP_WAITING" })
      }
    }
    const wire = (reg: ServiceWorkerRegistration) => {
      activeReg = reg
      if (reg.waiting && navigator.serviceWorker.controller) activateWaiting()
      reg.addEventListener("updatefound", () => {
        const next = reg.installing
        if (!next) return
        next.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller) activateWaiting()
        })
      })
    }
    void navigator.serviceWorker.register("/offline-worker.js", { scope: "/", updateViaCache: "none" })
      .then(wire)
      .catch(() => {})
    document.addEventListener("visibilitychange", activateWaiting)
    window.addEventListener("pagehide", activateWaiting)
    return () => {
      document.removeEventListener("visibilitychange", activateWaiting)
      window.removeEventListener("pagehide", activateWaiting)
    }
  }, [])
  return null
}
