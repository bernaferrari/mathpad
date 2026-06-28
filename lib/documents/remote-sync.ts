/**
 * Optional remote document sync (Turso/libSQL via server actions).
 * Local library remains authoritative offline; remote is best-effort merge.
 */
import {
  getDocuments,
  saveDocument,
} from "@/app/actions/documents"
import {
  listLocalDocuments,
  saveLocalDocument,
  type LocalDocument,
} from "@/lib/documents/local-store"

export type SyncResult = {
  pulled: number
  pushed: number
  error?: string
}

/** Pull remote docs into local (newer remote wins by lastModified). */
export async function pullRemoteIntoLocal(): Promise<SyncResult> {
  try {
    const remote = await getDocuments()
    let pulled = 0
    for (const doc of remote) {
      const local = listLocalDocuments().find((d) => d.id === doc.id)
      const remoteTime = new Date(doc.lastModified).getTime()
      const localTime = local ? new Date(local.lastModified).getTime() : 0
      if (!local || remoteTime > localTime) {
        saveLocalDocument({
          id: doc.id,
          title: doc.title,
          content: doc.content,
        })
        pulled++
      }
    }
    return { pulled, pushed: 0 }
  } catch (e) {
    return {
      pulled: 0,
      pushed: 0,
      error: friendlyRemoteError(e, "pull"),
    }
  }
}

/** Push all local docs to remote. */
export async function pushLocalToRemote(): Promise<SyncResult> {
  try {
    let pushed = 0
    for (const doc of listLocalDocuments()) {
      await saveDocument(doc.content, doc.title, doc.id)
      pushed++
    }
    return { pulled: 0, pushed }
  } catch (e) {
    return {
      pulled: 0,
      pushed: 0,
      error: friendlyRemoteError(e, "push"),
    }
  }
}

/** Pull then push (simple two-way sync). */
export async function syncDocuments(): Promise<SyncResult> {
  const pull = await pullRemoteIntoLocal()
  if (pull.error) return pull
  const push = await pushLocalToRemote()
  return {
    pulled: pull.pulled,
    pushed: push.pushed,
    error: push.error,
  }
}

export function localDocFromRemote(doc: {
  id: string
  title: string
  content: string
  lastModified: Date | string | number
}): LocalDocument {
  return {
    id: doc.id,
    title: doc.title,
    content: doc.content,
    lastModified: new Date(doc.lastModified).toISOString(),
  }
}

// silence unused import if tree-shaken


function friendlyRemoteError(e: unknown, kind: string): string {
  const msg = e instanceof Error ? e.message : `${kind} failed`
  if (/Unauthorized/i.test(msg)) {
    return "Remote unavailable (local library still works)"
  }
  return msg
}
