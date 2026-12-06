export const IMAGE_SESSION_LOCK = "mathpad-photo-library"

/** Hold shared ownership while an editor or asynchronous import can create references. */
export async function holdImageSession(): Promise<() => void> {
  if (typeof navigator === "undefined" || !navigator.locks) return () => {}
  return new Promise((resolve) => {
    void navigator.locks
      .request(IMAGE_SESSION_LOCK, { mode: "shared" }, () => new Promise<void>((release) => resolve(release)))
      .catch(() => resolve(() => {}))
  })
}
