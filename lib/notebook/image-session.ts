import { referencedImageIds } from "./backup"
import { IMAGE_SESSION_LOCK, holdImageSession } from "./image-lock"
import { hydrateNotebookStorage, legacyNotebooksMayExist, listNotebooks } from "./storage"
import { removeUnreferencedImages } from "./images"

export { holdImageSession }

/** Collect only between editing sessions. Open tabs retain their undo and drafts. */
export async function startImageSession(): Promise<() => void> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    try {
      await navigator.locks.request(IMAGE_SESSION_LOCK, { ifAvailable: true }, async (lock) => {
        // Collect only on a complete usable snapshot: an unreadable database or
        // an unresolvable spilled text must prevent collection, never count as empty.
        if (lock && !legacyNotebooksMayExist() && (await hydrateNotebookStorage())) {
          await removeUnreferencedImages(referencedImageIds(listNotebooks()))
        }
      })
    } catch {
      /* Unreadable notebook/image storage must never trigger deletion or block recovery. */
    }
  }
  return holdImageSession()
}
