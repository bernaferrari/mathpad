"use client"

import { useEffect, useRef, useState, type MouseEvent } from "react"
import { PencilLine, RotateCcw } from "lucide-react"
import dynamic from "next/dynamic"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { Button } from "@/components/ui/button"
import { applyDecimalPreference, localizeSource, readDecimalPreference, type DecimalMark } from "@/lib/notebook/locale"
import { cn } from "@/lib/utils"
import { DEMOS, type DemoId, type DemoPreviews, type PreviewLine } from "./demos"

const loadEditor = () => import("@/components/editor/notebook-editor")
const NotebookEditor = dynamic(() => loadEditor().then((m) => m.NotebookEditor), { ssr: false })

interface ClickIntent {
  lineIndex: number
  offset?: number
  selectText?: string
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
  return Math.round(span[0] + ratio * (span[1] - span[0]))
}

function PreviewLines({ lines, onInteract }: { lines: PreviewLine[]; onInteract: (intent: ClickIntent) => void }) {
  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    const p = target?.closest<HTMLParagraphElement>("p")
    const paragraphs = [...e.currentTarget.querySelectorAll("p")]
    const lineIndex = p ? paragraphs.indexOf(p) : -1
    if (lineIndex < 0) {
      onInteract({ lineIndex: Math.max(0, paragraphs.length - 1) })
      return
    }
    if (target?.closest(".np-answer")) {
      onInteract({ lineIndex, toggleWork: true })
      return
    }
    const num = target?.closest<HTMLElement>(".np-num")
    if (num?.textContent) {
      onInteract({ lineIndex, selectText: num.textContent })
      return
    }
    onInteract({ lineIndex, offset: offsetInPreviewLine(target, e) })
  }

  // Same classes and markup as the editor, so it reads identically.
  return (
    <div className="np-editor">
      <div className="np-paper np-compact cursor-text" aria-label="Notebook preview" onClick={handleClick}>
        {lines.map((line, i) => (
          <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
        ))}
      </div>
    </div>
  )
}

export function LiveDemo({ previews }: { previews: DemoPreviews }) {
  const editor = useRef<NotebookEditorHandle>(null)
  const pendingIntent = useRef<ClickIntent | null>(null)
  const preloaded = useRef(false)
  const [decimal, setDecimal] = useState<DecimalMark>(".")
  const [activeTab, setActiveTab] = useState<DemoId>("quick")
  const [started, setStarted] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => setDecimal(applyDecimalPreference(readDecimalPreference(), false).decimal), [])

  const currentDemo = DEMOS.find((d) => d.id === activeTab) ?? DEMOS[0]
  const source = localizeSource(currentDemo.source, decimal)

  const warmPreload = () => {
    if (preloaded.current) return
    preloaded.current = true
    void loadEditor()
  }

  const selectTab = (id: DemoId) => {
    setActiveTab(id)
    if (ready) {
      const next = DEMOS.find((d) => d.id === id) ?? DEMOS[0]
      editor.current?.setText(localizeSource(next.source, decimal))
    }
  }

  const handlePreviewInteract = (intent: ClickIntent) => {
    pendingIntent.current = intent
    setStarted(true)
  }

  const handleReady = () => {
    setReady(true)
    const intent = pendingIntent.current
    pendingIntent.current = null
    if (intent) {
      // Wait one frame for the editor div to unhide before focusing/selecting.
      requestAnimationFrame(() => {
        editor.current?.focusLine(intent.lineIndex, {
          offset: intent.offset,
          selectText: intent.selectText,
          toggleWork: intent.toggleWork,
        })
      })
    }
  }

  return (
    <section
      aria-label="Interactive example"
      className="min-w-0"
      onPointerEnter={warmPreload}
      onFocus={warmPreload}
    >
      <div className="overflow-hidden rounded-2xl bg-paper shadow-(--demo-shadow)">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/70 px-3 py-1.5 sm:px-5">
          <div role="tablist" aria-label="Example topics" className="flex flex-wrap items-center gap-0.5">
            {DEMOS.map((d) => {
              const selected = d.id === activeTab
              return (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => selectTab(d.id)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    selected
                      ? "bg-paper text-foreground shadow-(--elevation-item)"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {d.label}
                </button>
              )
            })}
          </div>
          <Button
            className="press min-h-11 text-xs sm:h-8 sm:min-h-0"
            variant={ready ? "ghost" : "secondary"}
            size="sm"
            aria-disabled={started && !ready ? true : undefined}
            onClick={() => {
              if (ready) editor.current?.setText(source)
              else setStarted(true)
            }}
          >
            {ready ? <RotateCcw aria-hidden /> : <PencilLine aria-hidden />}
            {ready ? "Reset example" : started ? "Opening…" : "Try the live notebook"}
          </Button>
        </div>

        <div className="np-sheet relative px-4 py-5 sm:px-7 sm:py-6" aria-busy={started && !ready}>
          {!ready && (
            <PreviewLines lines={previews[activeTab][decimal]} onInteract={handlePreviewInteract} />
          )}
          {started && (
            <div hidden={!ready}>
              <NotebookEditor
                ref={editor}
                compact
                docKey="demo"
                initialText={source}
                onReady={handleReady}
                onChange={ignore}
                onEvaluate={ignore}
              />
            </div>
          )}
        </div>
      </div>

      <p className="mt-3 px-1 text-xs leading-relaxed text-muted-foreground">
        {currentDemo.hint}
      </p>
    </section>
  )
}
