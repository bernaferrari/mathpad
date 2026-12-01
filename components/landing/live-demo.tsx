"use client"

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { ArrowUpRight, Download, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { localizeSource } from "@/lib/notebook/locale"
import { holdImageSession } from "@/lib/notebook/image-session"
import { cn } from "@/lib/utils"
import { DEMOS, type DemoId, type DemoPreviews } from "./demos"
import { LiveNotebook, type LiveNotebookHandle } from "./live-notebook"

/** The pendulum, beside its notebook: length, not a scaled simulation. */
function PendulumDrawing() {
  return (
    <svg viewBox="0 0 180 180" aria-hidden className="pointer-events-none mt-2 w-full max-w-52 text-muted-foreground/70">
      <g fill="none" stroke="currentColor" strokeWidth="1.5">
        {/* support */}
        <path d="M58 17h64" strokeWidth="2.5" />
        {/* dashed vertical reference through the pivot */}
        <path d="M90 20 V152" strokeDasharray="3 5" strokeWidth="1" opacity="0.55" />
        {/* the swing arc */}
        <path d="M44 144 A132 132 0 0 0 136 144" strokeWidth="1" opacity="0.7" />
        {/* the string, swung out */}
        <path d="M90 20 L134 144" />
      </g>
      <circle cx="90" cy="20" r="2.75" fill="currentColor" />
      <circle cx="134" cy="144" r="9" fill="currentColor" opacity="0.85" />
      <text x="122" y="86" fill="currentColor" stroke="none" fontSize="15" fontStyle="italic" fontFamily="Georgia, 'Times New Roman', serif">L</text>
    </svg>
  )
}

/**
 * The hero: MathPad itself, in a window. One strip of notebooks, the live
 * page, a physics note and the actions — the notebook itself is the example.
 */
export function LiveDemo({ previews }: { previews: DemoPreviews }) {
  const notebook = useRef<LiveNotebookHandle>(null)
  const [activeId, setActiveId] = useState<DemoId>("pendulum")
  const [edited, setEdited] = useState(false)
  // Each demo's visitor draft survives tab switches; an empty page is a draft too.
  const drafts = useRef<Partial<Record<DemoId, string>>>({})
  const opening = useRef(false)
  const demo = DEMOS.find((d) => d.id === activeId) ?? DEMOS[0]
  const featured = demo.id === "pendulum"

  // While a live editor is mounted its photos must not be collected by another
  // tab's session — hold the shared image lock (releasing even if we unmount first).
  useEffect(() => {
    let release: (() => void) | undefined
    let cancelled = false
    void holdImageSession().then((acquired) => {
      if (cancelled) acquired()
      else release = acquired
    }, () => {})
    return () => {
      cancelled = true
      release?.()
    }
  }, [])

  const select = (id: DemoId) => {
    setActiveId(id)
    const draft = drafts.current[id]
    const source = localizeSource(DEMOS.find((d) => d.id === id)?.source ?? "")
    setEdited(draft !== undefined && draft !== source)
  }

  const download = async () => {
    try {
      const text = (await notebook.current?.withAnswers()) ?? notebook.current?.getText() ?? demo.source
      const { downloadText, slugify } = await import("@/lib/notebook/export")
      downloadText(`${slugify(demo.title)}.txt`, text)
    } catch {
      toast.error("Couldn’t download this notebook", { description: "Try again once the answers appear." })
    }
  }

  const open = async () => {
    if (opening.current) return
    opening.current = true
    // Capture before the first await: hydration can take long enough for the
    // visitor to switch demos, and exporting another demo's draft under this
    // title would silently lose the distinction.
    const title = demo.title
    const text = notebook.current?.getText() ?? localizeSource(demo.source)
    try {
      const storage = await import("@/lib/notebook/storage")
      await storage.hydrateNotebookStorage()
      const nb = storage.createNotebook({ title, text })
      storage.setActiveNotebookId(nb.id)
      // No opening reset on success: navigation may be slow, and a second click
      // in that window would create a duplicate notebook.
      location.assign("/app")
    } catch {
      // Nothing navigated away: the edits are still on the page, so retrying is safe.
      toast.error("Couldn’t open this notebook", { description: "Your edits are still here — try again." })
      opening.current = false
    }
  }

  // Roving-tabindex keyboard navigation across the horizontal strip.
  const tabKeys = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
    const index = tabs.indexOf(e.target as HTMLElement)
    if (index < 0) return
    e.preventDefault()
    const next =
      e.key === "Home" ? 0 :
      e.key === "End" ? tabs.length - 1 :
      (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length
    tabs[next]?.focus()
    tabs[next]?.click()
  }

  return (
    <section aria-label="Interactive example" className="min-w-0">
      <div className="np-app-window overflow-hidden rounded-2xl bg-card shadow-(--demo-shadow)">
        {/* Example notebooks, one strip above the page. */}
        <div role="tablist" aria-label="Example notebooks" className="flex min-w-0 gap-1 overflow-x-auto border-b border-border/60 px-2 sm:px-5" onKeyDown={tabKeys}>
          {DEMOS.map((d) => {
            const selected = d.id === activeId
            return (
              <button
                key={d.id}
                type="button"
                role="tab"
                id={`demo-tab-${d.id}`}
                aria-selected={selected}
                aria-controls="demo-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => select(d.id)}
                className={cn(
                  "min-h-11 shrink-0 border-b-2 px-2.5 text-sm font-medium sm:px-4",
                  selected ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {d.label}
              </button>
            )
          })}
        </div>

        {/* The notebook */}
        <div
          role="tabpanel"
          id="demo-panel"
          aria-labelledby={`demo-tab-${activeId}`}
          data-example={demo.id}
          className="np-sheet np-demo-sheet px-4 py-6 sm:px-12 sm:py-8"
        >
          <div className={cn(featured && "lg:mx-auto lg:grid lg:max-w-3xl lg:grid-cols-[minmax(0,1fr)_12rem] lg:items-center lg:gap-10")}>
            <div className="min-w-0">
              <LiveNotebook
                key={activeId}
                ref={notebook}
                label={`${demo.title} example notebook`}
                source={demo.source}
                previews={previews[activeId]}
                draft={drafts.current[activeId]}
                onChange={(text) => {
                  drafts.current[activeId] = text
                  setEdited(text !== localizeSource(demo.source))
                }}
              />
            </div>
            {featured && (
              <div className="hidden lg:block">
                <PendulumDrawing />
              </div>
            )}
          </div>
        </div>

        {/* Hint and actions, behind a fine rule. All hints share one grid cell
            so the tallest is always reserved: switching demos never moves the
            section below. Noncurrent hints are invisible and aria-hidden but
            still size the cell. */}
        <div className="flex flex-col gap-1 border-t border-border/60 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
          <div data-demo-hint className="grid min-w-0 text-[13px] leading-relaxed text-muted-foreground">
            {DEMOS.map((d) => (
              <p key={d.id} aria-hidden={d.id !== activeId || undefined} className={cn("col-start-1 row-start-1", d.id !== activeId && "invisible")}>
                {d.hint}
              </p>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* The Reset slot always exists, so its appearance never shifts
                the actions beside it. */}
            <button
              type="button"
              onClick={() => { delete drafts.current[activeId]; notebook.current?.reset(); setEdited(false) }}
              disabled={!edited}
              className={cn(
                "press inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none",
                !edited && "invisible",
              )}
            >
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </button>
            <button
              type="button"
              onClick={() => void download()}
              aria-label={`Download ${demo.title} with answers`}
              title="Download with answers (.txt)"
              className="press hidden min-h-11 min-w-11 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:grid"
            >
              <Download className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void open()}
              className="press inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 text-[12.5px] font-medium text-foreground hover:bg-accent"
            >
              Open in MathPad <ArrowUpRight className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
