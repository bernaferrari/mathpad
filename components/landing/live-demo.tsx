"use client"

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { ArrowUpRight, Download, Plus, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { Logo } from "@/components/app/logo"
import { formatValue } from "@/lib/notebook/format"
import { MathName } from "@/components/app/math-name"
import { localizeSource } from "@/lib/notebook/locale"
import { holdImageSession } from "@/lib/notebook/image-session"
import { cn } from "@/lib/utils"
import { DEMOS, type DemoId, type DemoPreviews } from "./demos"
import { LiveNotebook, type LiveNotebookHandle } from "./live-notebook"

type Row = { name: string; value: string; fn?: boolean }

/**
 * The hero: MathPad itself, in a window. A sidebar of notebooks, the live
 * page, and the Values panel following your edits. Nothing here is a picture.
 */
export function LiveDemo({ previews }: { previews: DemoPreviews }) {
  const notebook = useRef<LiveNotebookHandle>(null)
  const [activeId, setActiveId] = useState<DemoId>("quick")
  const [live, setLive] = useState<Partial<Record<DemoId, Row[]>>>({})
  const [edited, setEdited] = useState(false)
  // Each demo's visitor draft survives tab switches; an empty page is a draft too.
  const drafts = useRef<Partial<Record<DemoId, string>>>({})
  const opening = useRef(false)
  const demo = DEMOS.find((d) => d.id === activeId) ?? DEMOS[0]
  const rows = live[activeId] ?? demo.values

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

  // Roving-tabindex keyboard navigation, horizontal or vertical per tablist.
  const tabKeys = (vertical: boolean) => (e: ReactKeyboardEvent<HTMLElement>) => {
    const forward = vertical ? "ArrowDown" : "ArrowRight"
    const backward = vertical ? "ArrowUp" : "ArrowLeft"
    if (![forward, backward, "Home", "End"].includes(e.key)) return
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
    const index = tabs.indexOf(e.target as HTMLElement)
    if (index < 0) return
    e.preventDefault()
    const next =
      e.key === "Home" ? 0 :
      e.key === "End" ? tabs.length - 1 :
      (index + (e.key === forward ? 1 : -1) + tabs.length) % tabs.length
    tabs[next]?.focus()
    tabs[next]?.click()
  }

  return (
    <section aria-label="Interactive example" className="min-w-0">
      {/* Phones: the notebook list becomes tabs above the window. */}
      <div role="tablist" aria-label="Example notebooks" className="mb-3 flex gap-1 overflow-x-auto md:hidden" onKeyDown={tabKeys(false)}>
        {DEMOS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            id={`m-demo-tab-${d.id}`}
            aria-selected={d.id === activeId}
            aria-controls="demo-panel"
            tabIndex={d.id === activeId ? 0 : -1}
            onClick={() => select(d.id)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
              d.id === activeId ? "bg-foreground text-background" : "bg-secondary text-muted-foreground",
            )}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="np-app-window overflow-hidden rounded-2xl bg-card shadow-(--demo-shadow)">
        <div className="grid md:grid-cols-[13.5rem_1fr] lg:grid-cols-[13.5rem_1fr_15rem]">
          {/* Sidebar */}
          <aside className="hidden flex-col border-r border-border/70 md:flex">
            <div className="flex h-12 items-center px-3.5"><span className="scale-90 origin-left"><Logo /></span></div>
            <div className="px-3">
              <a href="/app#new" className="press flex h-8 items-center gap-2 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-foreground">
                <Plus className="size-3.5" aria-hidden /> New notebook
              </a>
            </div>
            <div role="tablist" aria-label="Example notebooks" aria-orientation="vertical" className="mt-3 space-y-0.5 px-2 pb-3" onKeyDown={tabKeys(true)}>
              {DEMOS.map((d) => {
                const selected = d.id === activeId
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="tab"
                    id={`s-demo-tab-${d.id}`}
                    aria-selected={selected}
                    aria-controls="demo-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => select(d.id)}
                    className={cn(
                      "block w-full rounded-lg px-2.5 py-2 text-left transition-[background-color,box-shadow] duration-150",
                      selected ? "bg-paper shadow-(--elevation-item)" : "hover:bg-accent/70",
                    )}
                  >
                    <span className="block truncate text-[13px] font-medium text-foreground">{d.title}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{d.label}</span>
                  </button>
                )
              })}
            </div>
          </aside>

          {/* The notebook */}
          <div className="flex min-w-0 flex-col">
            <div className="flex h-12 items-center gap-2 border-b border-border/70 px-4">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{demo.title}</span>
              {edited && (
                <button
                  type="button"
                  onClick={() => { delete drafts.current[activeId]; notebook.current?.reset(); setEdited(false) }}
                  className="press inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <RotateCcw className="size-3.5" aria-hidden /> Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => void download()}
                aria-label={`Download ${demo.title} with answers`}
                title="Download with answers (.txt)"
                className="press hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:grid"
              >
                <Download className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => void open()}
                className="press inline-flex h-8 items-center gap-1 rounded-md bg-secondary px-2.5 text-[12.5px] font-medium text-foreground hover:bg-accent"
              >
                Open in MathPad <ArrowUpRight className="size-3.5" aria-hidden />
              </button>
            </div>
            <div className="bg-background/60 p-2.5 sm:p-4">
              <div
                role="tabpanel"
                id="demo-panel"
                aria-label={demo.title}
                className="np-sheet np-demo-sheet rounded-xl px-5 py-5 shadow-(--elevation-paper) sm:px-8 sm:py-6"
              >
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
                  onEvaluate={(snapshot) => {
                    const next: Row[] = [
                      ...Object.entries(snapshot.variables).map(([name, value]) => ({ name, value: formatValue(value) })),
                      ...Object.values(snapshot.functions).map((f) => ({ name: `${f.name}(${f.params.join(", ")})`, value: f.body, fn: true })),
                    ]
                    setLive((all) => ({ ...all, [activeId]: next }))
                  }}
                />
              </div>
            </div>
          </div>

          {/* Values panel */}
          <aside aria-label="Values" className="hidden border-l border-border/70 lg:block">
            <div className="flex h-12 items-center px-4 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Values</div>
            <ul className="mx-3 divide-y divide-border/60 overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)">
              {rows.map((row) => (
                <li key={row.name} className="flex items-baseline justify-between gap-3 px-3 py-2 font-mono text-[12.5px]">
                  <span className={cn("shrink-0 font-semibold", row.fn ? "text-[color:var(--fn-ink)]" : "text-[color:var(--var-ink)]")}>
                    {row.fn ? row.name : <MathName name={row.name} />}
                  </span>
                  <span className="min-w-0 truncate text-right font-sans text-[13px] font-medium tabular-nums text-foreground" title={row.value}>{row.value}</span>
                </li>
              ))}
            </ul>
            <p className="mx-4 mt-3 text-[11.5px] leading-relaxed text-muted-foreground">Change a number on the page. Everything here follows.</p>
          </aside>
        </div>
      </div>

      {/* All hints share one grid cell so the tallest is always reserved:
          switching demos never moves the section below. Noncurrent hints are
          invisible and aria-hidden but still size the cell. */}
      <div className="mt-3 grid px-1 text-[13px] leading-relaxed text-muted-foreground">
        {DEMOS.map((d) => (
          <p key={d.id} aria-hidden={d.id !== activeId || undefined} className={cn("col-start-1 row-start-1", d.id !== activeId && "invisible")}>
            {d.hint}
          </p>
        ))}
      </div>
    </section>
  )
}
