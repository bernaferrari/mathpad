import {referencedImageIds} from "./backup"
import {listNotebooks} from "./storage"
import {removeUnreferencedImages} from "./images"

const LOCK = "mathpad-photo-library"

/** Hold shared ownership while an editor or asynchronous import can create references. */
export async function holdImageSession(): Promise<() => void> {
  if (typeof navigator === "undefined" || !navigator.locks) return () => {}
  return new Promise(resolve => {
    void navigator.locks.request(LOCK, {mode: "shared"}, () => new Promise<void>(release => resolve(release)))
      .catch(() => resolve(() => {}))
  })
}

/** Collect only between editing sessions. Open tabs retain their undo and drafts. */
export async function startImageSession(): Promise<() => void> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    try {
      await navigator.locks.request(LOCK, {ifAvailable: true}, async lock => {
        if (lock) await removeUnreferencedImages(referencedImageIds(listNotebooks()))
      })
    } catch { /* Unreadable notebook/image storage must never trigger deletion or block recovery. */ }
  }
  return holdImageSession()
}
