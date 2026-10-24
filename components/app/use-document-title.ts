"use client"

import { useEffect } from "react"

/**
 * The tab shows the notebook's name. Next re-applies the page's metadata
 * title when the router syncs (we call history.replaceState to tidy the URL),
 * so keep ours in place when the <title> element changes underneath us.
 */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title
    const observer = new MutationObserver(() => {
      if (document.title !== title) document.title = title
    })
    observer.observe(document.head, { subtree: true, childList: true, characterData: true })
    return () => observer.disconnect()
  }, [title])
}
