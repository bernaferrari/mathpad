"use client"

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import dynamic from "next/dynamic"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import type { NotebookSnapshot } from "@/lib/notebook/lines"
import {
  applyDecimalPreference,
  delocalize,
  localizeSource,
  readDecimalPreference,
  type DecimalMark,
} from "@/lib/notebook/locale"
import { scrubbedNumber } from "@/lib/notebook/scrub"
import { tokenOffset } from "@/lib/notebook/token-offset"
import type { PreviewLine } from "./demos"

export const loadEditor = () => import("@/components/editor/notebook-editor")
const NotebookEditor = dynamic(() => loadEditor().then((m) => m.NotebookEditor), { ssr: false })
const loadGraph = () => import("./live-notebook-graph-dialog")
const LiveNotebookGraphDialog = dynamic(() => loadGraph().then((m) => m.LiveNotebookGraphDialog), { ssr: false })

interface ClickIntent {
  lineIndex: number
  offset?: number
  selectLength?: number
  toggleWork?: boolean
}

const ignore = () => {}

/** Map a click on a typeset preview token to its source offset (`data-np-src="from:to"`). */
function offsetInPreviewLine(target: HTMLElement | null, e: MouseEvent): number | undefined {
  const token = target?.closest<HTMLElement>("[data-np-src]")
  const span = token?.dataset.npSrc?.split(":").map(Number)
  if (!token || !span || span.length !== 2 || !span.every(Number.isFinite)) return undefined
  const rect = token.getBoundingClientRect()
  const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 1
  return tokenOffset(token, span[0], span[1], ratio)
}

interface ScrubCommit {
  lineIndex: number
  offset: number
  length: number
  nextText: string
}

/**
 * The same number scrub the editor performs, driven against the static
 * preview markup: the token text updates live in the DOM, and the gesture
 * reports its phases so the parent can freeze the editor swap mid-drag and
 * commit the exact source range on release. A click without a drag still
 * selects the number — the trailing click event of a real drag is swallowed.
 */
function PreviewLines({
  lines,
  decimal,
  onInteract,
  onScrubStart,
  onScrubCommit,
  onScrubEnd,
}: {
  lines: PreviewLine[]
  decimal: DecimalMark
  onInteract: (intent: ClickIntent) => void
  onScrubStart: () => void
  onScrubCommit: (commit: ScrubCommit) => void
  onScrubEnd: () => void
}) {
  // A completed drag is followed by a click event that must not select; a
  // drag ending outside the window is not, so the suppression times out.
  const swallowClickAt = useRef(0)
  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() - swallowClickAt.current < 500) {
      swallowClickAt.current = 0
      return
    }
    const target = e.target as HTMLElement | null
    const p = target?.closest<HTMLParagraphElement>("p")
    const paragraphs = [...e.currentTarget.querySelectorAll("p")]
    const lineIndex = p ? paragraphs.indexOf(p) : -1
    if (lineIndex < 0) return onInteract({ lineIndex: Math.max(0, paragraphs.length - 1) })
    if (target?.closest(".np-answer")) return onInteract({ lineIndex, toggleWork: true })
    const num = target?.closest<HTMLElement>(".np-num")
    if (num?.textContent) {
      const off = Number(num.dataset.npOff)
      if (Number.isFinite(off)) return onInteract({ lineIndex, offset: off, selectLength: num.textContent.length })
    }
    onInteract({ lineIndex, offset: offsetInPreviewLine(target, e) })
  }

  // The active gesture's teardown, so unmounting mid-drag never leaks window
  // listeners or the body class.
  const gestureCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => gestureCleanup.current?.(), [])

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    const target = e.target as HTMLElement | null
    const num = target?.closest<HTMLElement>(".np-num")
    if (!num) return
    const p = target?.closest<HTMLParagraphElement>("p")
    const paragraphs = [...e.currentTarget.querySelectorAll("p")]
    const lineIndex = p ? paragraphs.indexOf(p) : -1
    if (lineIndex < 0) return
    const offset = Number(num.dataset.npOff)
    const original = num.textContent ?? ""
    if (!Number.isFinite(offset) || !Number.isFinite(Number(original.replaceAll("_", "").replace(",", ".")))) return

    // Freeze the preview→editor swap from the moment the pointer is on a
    // number: even a gesture that never becomes a drag must not lose its
    // target underneath, and the unfreeze on release keeps click-to-select.
    onScrubStart()

    const startX = e.clientX
    const startY = e.clientY
    let dragging = false
    let last = original

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== e.pointerId) return
      const dx = move.clientX - startX
      // A vertical touch motion is scrolling, not scrubbing: end the gesture
      // and let the browser take the scroll.
      if (!dragging && e.pointerType === "touch" && Math.abs(move.clientY - startY) > Math.abs(dx)) {
        end()
        return
      }
      if (!dragging && Math.abs(dx) < (e.pointerType === "touch" ? 8 : 3)) return
      if (!dragging) {
        dragging = true
        // Loading the editor starts now, while the drag is still in progress.
        onInteract({ lineIndex })
        document.body.classList.add("np-scrubbing")
      }
      last = scrubbedNumber(original, dx, { altKey: move.altKey, shiftKey: move.shiftKey }, decimal)
      // The token may re-render? No — the preview is static markup, so the
      // captured node stays valid for the whole gesture.
      if (num.isConnected) num.textContent = last
    }
    const cleanup = () => {
      gestureCleanup.current = null
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      document.body.classList.remove("np-scrubbing")
    }
    // A gesture ending without a commit — click, scroll, cancel — restores the
    // token to the number the page actually holds.
    const end = () => {
      cleanup()
      if (num.isConnected) num.textContent = original
      onScrubEnd()
    }
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== e.pointerId) return
      if (!dragging) {
        end()
        return
      }
      swallowClickAt.current = Date.now()
      if (up.type === "pointercancel") {
        end()
        return
      }
      cleanup()
      onScrubCommit({ lineIndex, offset, length: original.length, nextText: last })
    }
    gestureCleanup.current = () => {
      cleanup()
      if (dragging && num.isConnected) num.textContent = original
      onScrubEnd()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
  }

  // Same classes and markup as the editor, so it reads identically.
  return (
    <div className="np-editor">
      <div className="np-paper np-compact cursor-text" onClick={handleClick} onPointerDown={handlePointerDown}>
        {lines.map((line, i) => (
          <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
        ))}
      </div>
    </div>
  )
}

export interface LiveNotebookHandle {
  reset: () => void
  /** What's on the page now, edits included. */
  getText: () => string
  /** Replace one range on a line without stealing focus. */
  replaceRange: (lineIndex: number, fromOffset: number, toOffset: number, text: string, scrub?: boolean) => boolean
  /** The text with every answer filled in, once the editor is live. */
  withAnswers: () => Promise<string>
}

interface Props {
  source: string
  previews: Record<DecimalMark, PreviewLine[]>
  label: string
  onEvaluate?: (snapshot: NotebookSnapshot) => void
  eager?: boolean
  onLive?: () => void
  /** Lines (0-based) whose work starts unfolded, as in the preview. */
  openWork?: number[]
  /** A preserved visitor draft from an earlier mount of this notebook. */
  draft?: string
  onChange?: (text: string) => void
}

/**
 * A notebook on the landing page that is the real editor. It opens as a
 * server-rendered preview with identical markup, and swaps in the editor as
 * soon as it scrolls into view (or is touched), so there is nothing to click
 * first and nothing visibly changes when it goes live.
 */
export const LiveNotebook = forwardRef<LiveNotebookHandle, Props>(function LiveNotebook(
  { source, previews, label, onEvaluate, onLive, openWork, draft, onChange, eager = false },
  ref,
) {
  const root = useRef<HTMLDivElement>(null)
  const editor = useRef<NotebookEditorHandle>(null)
  const editorReady = useRef(false)
  const exportWaiters = useRef(new Set<() => void>())
  useEffect(() => {
    const waiters = exportWaiters.current
    return () => {
      for (const wake of waiters) wake()
    }
  }, [])
  const pendingIntent = useRef<ClickIntent | null>(null)
  const [decimal, setDecimal] = useState<DecimalMark>(".")
  // A preserved draft is not the authored source: the typeset preview (and its
  // source offsets) describe the original demo, so a restored draft must go
  // live immediately rather than ever showing — or scrubbing — stale markup.
  const draftText = draft ?? null
  const [observerStarted, setStarted] = useState(false)
  const [ready, setReady] = useState(false)
  const text = localizeSource(source, decimal)
  const textRef = useRef(text)
  const draftRef = useRef(draft)
  const draftDiffers = draftText != null && draftText !== text
  // Once live, the editor stays mounted: a Reset that clears the draft must
  // not unmount it while the preview is already hidden (an empty notebook).
  const started = observerStarted || eager || draftDiffers || ready
  // A preserved draft wins over the original source: tabs restore exactly what
  // the visitor typed, empty page included.
  // A preview scrub commits into this override: it becomes the editor's text
  // whether the editor is still loading, already mounted hidden, or not yet
  // started at all — and the draft the parent keeps.
  const [overrideText, setOverrideText] = useState<string | null>(null)
  // Updated synchronously inside the commit itself: a follow-up gesture can
  // never resolve its base from a pre-commit render.
  const committedRef = useRef<string | null>(null)
  const initial = overrideText ?? draft ?? text
  const initialRef = useRef(initial)
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    textRef.current = text
    draftRef.current = draft
    initialRef.current = initial
    onChangeRef.current = onChange
  }, [text, draft, initial, onChange])
  // While a scrub gesture owns a preview number the swap must wait: hiding the
  // preview mid-drag would steal the token (and the gesture) from the pointer.
  const [scrubbing, setScrubbing] = useState(false)
  const swapped = ready && !scrubbing
  // The full graph, opened from a spark. The snapshot of the last evaluation
  // supplies functions/variables; the source is canonicalized back to dot
  // decimals because the graph worker parses the international syntax.
  const lastSnapshot = useRef<NotebookSnapshot | null>(null)
  const sparkToRestore = useRef<HTMLElement | null>(null)
  const [graph, setGraph] = useState<{
    focus: import("@/lib/math/notebook.worker").GraphFocus
    functions: NotebookSnapshot["functions"]
    variables: NotebookSnapshot["variables"]
    source: string
  } | null>(null)
  const openGraph = (focus: import("@/lib/math/notebook.worker").GraphFocus) => {
    const name = focus.definition.name
    const snapshot = lastSnapshot.current
    if (!snapshot) return
    // The spark's own click never focuses it (its mousedown is prevented so the
    // editor keeps the caret), so capture the element to restore explicitly.
    sparkToRestore.current =
      root.current?.querySelector<HTMLElement>(`[aria-label="Open the graph of ${CSS.escape(name)}"]`) ?? null
    setGraph({
      focus,
      functions: snapshot.functions,
      variables: snapshot.variables,
      source: delocalize(editor.current?.getText() ?? initialRef.current, decimal),
    })
    setGraphOpen(true)
  }
  const [graphOpen, setGraphOpen] = useState(false)

  useEffect(() => {
    queueMicrotask(() => setDecimal(applyDecimalPreference(readDecimalPreference(), false).decimal))
  }, [])

  useEffect(() => {
    if (ready) void loadGraph()
  }, [ready])

  // Go live when near the viewport, after the page has settled.
  useEffect(() => {
    const el = root.current
    if (!el || started) return
    let idle: number | undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        observer.disconnect()
        const start = () => setStarted(true)
        idle =
          typeof window.requestIdleCallback === "function"
            ? window.requestIdleCallback(start, { timeout: 1200 })
            : (setTimeout(start, 200) as unknown as number)
      },
      { rootMargin: "200px" },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (idle === undefined) return
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle)
      else clearTimeout(idle)
    }
  }, [started])

  useImperativeHandle(
    ref,
    () => ({
      // Reset goes back to the original demo; the draft is the parent's to clear.
      reset: () => {
        committedRef.current = null
        setOverrideText(null)
        editor.current?.setText(textRef.current)
      },
      getText: () => editor.current?.getText() ?? committedRef.current ?? initialRef.current,
      replaceRange: (lineIndex, fromOffset, toOffset, nextText, scrub = false) => {
        if (editor.current) {
          return editor.current.replaceRange(lineIndex, fromOffset, toOffset, nextText, scrub)
        }
        const base = committedRef.current ?? initialRef.current
        const lines = base.split("\n")
        if (lineIndex < 0 || lineIndex >= lines.length) return false
        const line = lines[lineIndex]
        const from = Math.max(0, Math.min(fromOffset, line.length))
        const to = Math.max(from, Math.min(toOffset, line.length))
        if (line.slice(from, to) === nextText) return false
        lines[lineIndex] = line.slice(0, from) + nextText + line.slice(to)
        const next = lines.join("\n")
        committedRef.current = next
        setOverrideText(next)
        setStarted(true)
        onChangeRef.current?.(next)
        return true
      },
      withAnswers: async () => {
        if (!editorReady.current) {
          setStarted(true)
          await new Promise<void>((resolve) => exportWaiters.current.add(resolve))
        }
        if (!editor.current) throw new Error("The example was closed")
        const evaluated = await editor.current.evaluated()
        const { textWithAnswers } = await import("@/lib/notebook/export")
        return textWithAnswers(evaluated.text, evaluated.lines)
      },
    }),
    [],
  )

  // The editor exists before its first answers do; unfold work now, and
  // swap it in only once it has answers, so it matches the preview exactly.
  const handleReady = () => {
    editorReady.current = true
    for (const wake of exportWaiters.current) wake()
    exportWaiters.current.clear()
    for (const line of openWork ?? []) editor.current?.focusLine(line, { toggleWork: true })
  }
  const handleEvaluate = (snapshot: NotebookSnapshot) => {
    lastSnapshot.current = snapshot
    onEvaluate?.(snapshot)
    if (ready) return
    setReady(true)
    onLive?.()
    const intent = pendingIntent.current
    pendingIntent.current = null
    if (intent) {
      requestAnimationFrame(() => editor.current?.focusLine(intent.lineIndex, intent))
    }
  }

  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      aria-busy={started && !ready}
      onPointerEnter={() => void loadEditor()}
    >
      {!swapped && draftDiffers && (
        // Plain text, no typeset answers or number tokens: the source-authored
        // preview cannot represent the visitor's draft, and its offsets must
        // never be applied to one. It only covers the moments until the editor
        // — already starting above — takes over with the draft as its text.
        <div className="np-editor">
          <div className="np-paper np-compact" aria-hidden>
            {(draftText ?? "").split("\n").map((line, i) => (
              <p key={i}>{line || "\u00a0"}</p>
            ))}
          </div>
        </div>
      )}
      {!swapped && !draftDiffers && (
        <PreviewLines
          lines={previews[decimal]}
          decimal={decimal}
          onInteract={(intent) => {
            if (ready) requestAnimationFrame(() => editor.current?.focusLine(intent.lineIndex, intent))
            else {
              pendingIntent.current = intent
              setStarted(true)
            }
          }}
          onScrubStart={() => setScrubbing(true)}
          onScrubEnd={() => setScrubbing(false)}
          onScrubCommit={({ lineIndex, offset, length, nextText }) => {
            setScrubbing(false)
            // The preview is only ever the unedited source (or a restored
            // draft), so the committed range lands exactly where the static
            // offsets say — never on a first textual occurrence.
            const base = editor.current?.getText() ?? committedRef.current ?? initialRef.current
            const baseLines = base.split("\n")
            let at = offset
            for (let i = 0; i < lineIndex && i < baseLines.length; i++) at += baseLines[i].length + 1
            const next = base.slice(0, at) + nextText + base.slice(at + length)
            committedRef.current = next
            setOverrideText(next)
            onChange?.(next)
            // One resulting text into the live editor whenever it exists —
            // still hidden mid-load or already evaluating; a not-yet-started
            // editor instead picks the override up as its initial text.
            editor.current?.setText(next)
          }}
        />
      )}
      {started && (
        <div hidden={!swapped}>
          <NotebookEditor
            ref={editor}
            compact
            docKey={label}
            initialText={initial}
            onReady={handleReady}
            onChange={onChange ?? ignore}
            onEvaluate={handleEvaluate}
            onOpenGraph={openGraph}
          />
        </div>
      )}
      {graphOpen && (
        <LiveNotebookGraphDialog
          open={graphOpen}
          onOpenChange={setGraphOpen}
          graph={graph}
          sparkToRestore={sparkToRestore}
        />
      )}
    </div>
  )
})
