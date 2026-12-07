"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Download, RotateCcw } from "lucide-react"
import { localizeSource } from "@/lib/notebook/locale"
import { holdImageSession } from "@/lib/notebook/image-lock"
import { cn } from "@/lib/utils"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DEMOS, type DemoId, type DemoPreviews } from "./demos"
import { LiveNotebook, type LiveNotebookHandle } from "./live-notebook"

/**
 * The hero: MathPad itself, in a window. One strip of notebooks, the live
 * page, a physics note and the actions — the notebook itself is the example.
 */
export function LiveDemo({ previews }: { previews: DemoPreviews }) {
  const notebook = useRef<LiveNotebookHandle>(null)
  const [activeId, setActiveId] = useState<DemoId>("ball")
  const [edited, setEdited] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // Each demo's visitor draft survives tab switches; an empty page is a draft too.
  const drafts = useRef<Partial<Record<DemoId, string>>>({})
  const [activeDraft, setActiveDraft] = useState<string | undefined>(undefined)
  const opening = useRef(false)
  const demo = DEMOS.find((d) => d.id === activeId) ?? DEMOS[0]
  const featured = demo.id === DEMOS[0].id

  // While a live editor is mounted its photos must not be collected by another
  // tab's session — hold the shared image lock (releasing even if we unmount first).
  useEffect(() => {
    let release: (() => void) | undefined
    let cancelled = false
    void holdImageSession().then(
      (acquired) => {
        if (cancelled) acquired()
        else release = acquired
      },
      () => {},
    )
    return () => {
      cancelled = true
      release?.()
    }
  }, [])

  const select = (id: DemoId) => {
    setActionError(null)
    setActiveId(id)
    const draft = drafts.current[id]
    setActiveDraft(draft)
    const source = localizeSource(DEMOS.find((d) => d.id === id)?.source ?? "")
    setEdited(draft !== undefined && draft !== source)
  }

  const download = async () => {
    setActionError(null)
    try {
      if (!notebook.current) throw new Error("The example is still opening")
      const text = await notebook.current.withAnswers()
      const { downloadText, slugify } = await import("@/lib/notebook/export")
      downloadText(`${slugify(demo.title)}.txt`, text)
    } catch {
      setActionError("Couldn’t download this notebook — try again once the answers appear.")
    }
  }

  const open = async () => {
    if (opening.current) return
    opening.current = true
    setActionError(null)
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
      setActionError("Couldn’t open this notebook — your edits are still here, try again.")
      opening.current = false
    }
  }

  return (
    <section aria-label="Interactive example" className="min-w-0">
      <Tabs
        value={activeId}
        onValueChange={(value) => {
          const next = DEMOS.find((item) => item.id === value)
          if (next) select(next.id)
        }}
        className="np-app-window min-w-0 gap-0 overflow-hidden rounded-2xl bg-card shadow-(--demo-shadow)"
      >
        <TabsList
          variant="line"
          aria-label="Example notebooks"
          className="flex h-auto w-full min-w-0 justify-start gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border/60 px-2 py-0 [scrollbar-width:none] sm:gap-1 sm:px-5 [&::-webkit-scrollbar]:hidden"
        >
          {DEMOS.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className="h-11 min-w-0 flex-1 px-1.5 text-[13px] after:bottom-0 sm:flex-none sm:px-4 sm:text-sm"
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {DEMOS.map((item) => (
          <TabsContent
            key={item.id}
            value={item.id}
            data-example={item.id}
            className="np-sheet np-demo-sheet grid px-5 pb-3 pt-4 sm:px-12 sm:py-8"
          >
            {/* Every tab is as tall as the tallest example: the others'
                static drawings sit invisibly in the same grid cell, so
                switching examples never moves the page below. */}
            {item.id === activeId &&
              DEMOS.filter((other) => other.id !== activeId).map((other) => (
                <div
                  key={other.id}
                  aria-hidden
                  inert
                  data-demo-sizer={other.id}
                  className={cn(
                    "invisible pointer-events-none col-start-1 row-start-1 min-w-0",
                    other.id === DEMOS[0].id && "np-featured lg:mx-auto lg:w-full lg:max-w-3xl",
                  )}
                >
                  <div className="np-editor">
                    <div className="np-paper np-compact">
                      {previews[other.id]["."].map((line, i) => (
                        <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            {item.id === activeId && (
              <div
                className={cn(
                  "col-start-1 row-start-1 min-w-0",
                  featured && "np-featured lg:mx-auto lg:w-full lg:max-w-3xl",
                )}
              >
                <LiveNotebook
                  key={activeId}
                  eager={featured}
                  ref={notebook}
                  label={`${demo.title} example notebook`}
                  source={demo.source}
                  previews={previews[activeId]}
                  draft={activeDraft}
                  onChange={(text) => {
                    drafts.current[activeId] = text
                    setEdited(text !== localizeSource(demo.source))
                  }}
                />
              </div>
            )}
          </TabsContent>
        ))}

        {/* Hint and actions, behind a fine rule. All hints share one grid cell
            so the tallest is always reserved: switching demos never moves the
            section below. Noncurrent hints are invisible and aria-hidden but
            still size the cell. */}
        <div className="flex flex-col gap-1 border-t border-border/60 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
          <div data-demo-hint className="grid min-w-0 text-[13px] leading-relaxed text-muted-foreground">
            {DEMOS.map((d) => (
              <p
                key={d.id}
                aria-hidden={d.id !== activeId || undefined}
                className={cn("col-start-1 row-start-1", d.id !== activeId && "invisible")}
              >
                {d.hint}
              </p>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* The Reset slot always exists, so its appearance never shifts
                the actions beside it. */}
            <button
              type="button"
              onClick={() => {
                delete drafts.current[activeId]
                setActiveDraft(undefined)
                notebook.current?.reset()
                setEdited(false)
              }}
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
              className={cn(
                "press inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 text-[12.5px] font-medium",
                edited ? "bg-primary text-primary-foreground hover:bg-primary/90" : "text-foreground hover:bg-accent",
              )}
            >
              Keep this notebook <ArrowUpRight className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
        {actionError && (
          <p role="alert" className="mt-2 text-right text-xs text-destructive">
            {actionError}
          </p>
        )}
      </Tabs>
    </section>
  )
}
