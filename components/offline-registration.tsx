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
    const hadController = Boolean(navigator.serviceWorker.controller)
    let reloading = false
    // Only ask a waiting worker to take over when the tab is actually leaving
    // (pagehide), never on visibilitychange — otherwise old chunk caches would
    // be purged underneath a live tab and break lazy imports.
    const activateOnExit = () => {
      if (activeReg?.waiting) {
        activeReg.waiting.postMessage({ type: "SKIP_WAITING" })
      }
    }
    // If another tab activates a newer worker while this tab is still open,
    // reload once so dynamic imports never hit purged chunks from the old build.
    const onControllerChange = () => {
      if (!hadController || reloading) return
      reloading = true
      window.location.reload()
    }
    const wire = (reg: ServiceWorkerRegistration) => {
      activeReg = reg
    }
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange)
    void navigator.serviceWorker
      .register("/offline-worker.js", { scope: "/", updateViaCache: "none" })
      .then(wire)
      .catch(() => {})
    window.addEventListener("pagehide", activateOnExit)
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange)
      window.removeEventListener("pagehide", activateOnExit)
    }
  }, [])
  return null
}
