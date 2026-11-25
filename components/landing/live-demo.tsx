"use client"

import { useEffect, useRef, useState, type MouseEvent } from "react"
import { PencilLine, RotateCcw } from "lucide-react"
import dynamic from "next/dynamic"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { Button } from "@/components/ui/button"
import { applyDecimalPreference, localizeNumberText, localizeSource, readDecimalPreference, type DecimalMark } from "@/lib/notebook/locale"
import { cn } from "@/lib/utils"
import { Answer, Arrow, Fn, Num, Var } from "./paper"

const loadEditor = () => import("@/components/editor/notebook-editor")
const NotebookEditor = dynamic(() => loadEditor().then((m) => m.NotebookEditor), { ssr: false })

type DemoId = "quick" | "physics" | "algebra" | "stats"

interface ClickIntent {
  lineIndex: number
  offset?: number
  selectText?: string
  toggleWork?: boolean
}

const DEMOS: { id: DemoId; label: string; hint: string; source: string }[] = [
  {
    id: "quick",
    label: "Quick math",
    hint: "Click any line or number to edit live, or click an answer to unfold the work.",
    source: `# Pizza night
pizzas = 3
slices = pizzas * 8 =>
friends = 5
each = slices / friends =>

price = 14.50
cost = pizzas * price =>
cost / friends =>`,
  },
  {
    id: "physics",
    label: "Physics",
    hint: "Click or drag the launch speed or angle to recompute flight time, range, and peak height.",
    source: `# Projectile motion
v0 = 24
theta = 38 deg
g = 9.81

flight = 2 * v0 * sin(theta) / g =>
range = v0 * cos(theta) * flight =>
peak = (v0 * sin(theta))^2 / (2 * g) =>`,
  },
  {
    id: "algebra",
    label: "Algebra",
    hint: "Define functions, solve equations symbolically, and take derivatives or integrals.",
    source: `# Solving & calculus
f(x) = x^2 - 5x + 6
f(4) =>

solve("x^2 - 5x + 6 = 0", "x") =>
deriv(f, 2.5) =>
integrate(f, 0, 3) =>`,
  },
  {
    id: "stats",
    label: "Lab stats",
    hint: "Paste trial data, compute spread, and reference values inside your notes with \${avg}.",
    source: `# Pendulum lab
trials = [9.78, 9.84, 9.81, 9.79, 9.83]
avg = mean(trials) =>
spread = stdev(trials) =>
err = abs(avg - 9.81) / 9.81 * 100 =>

Measured gravity averaged \${avg}.`,
  },
]

const ignore = () => {}

/** Estimate character offset within a preview `<p>` (excluding trailing answer text). */
function offsetInPreviewLine(p: HTMLElement, e: MouseEvent): number {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  let targetNode: Node | null = null
  let localOffset = 0
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(e.clientX, e.clientY)
    if (pos) {
      targetNode = pos.offsetNode
      localOffset = pos.offset
    }
  } else if (doc.caretRangeFromPoint) {
    const range = doc.caretRangeFromPoint(e.clientX, e.clientY)
    if (range) {
      targetNode = range.startContainer
      localOffset = range.startOffset
    }
  }
  if (!targetNode || !p.contains(targetNode)) return Number.MAX_SAFE_INTEGER

  let total = 0
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if ((node.parentElement)?.closest(".np-answer")) break
    if (node === targetNode) return total + localOffset
    total += node.textContent?.length ?? 0
  }
  return total
}

function PreviewLines({
  demoId,
  decimal,
  onInteract,
}: {
  demoId: DemoId
  decimal: DecimalMark
  onInteract: (intent: ClickIntent) => void
}) {
  const n = (v: string) => localizeNumberText(v, decimal)
  const sep = decimal === "," ? "; " : ", "

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    const p = target?.closest<HTMLParagraphElement>("p")
    const container = e.currentTarget
    const paragraphs = [...container.querySelectorAll("p")]
    const lineIndex = p ? paragraphs.indexOf(p) : -1
    if (lineIndex < 0 || !p) {
      onInteract({ lineIndex: Math.max(0, paragraphs.length - 1) })
      return
    }
    if (target?.closest(".np-answer")) {
      onInteract({ lineIndex, toggleWork: true })
      return
    }
    const numEl = target?.closest<HTMLElement>(".np-num")
    if (numEl?.textContent) {
      onInteract({ lineIndex, selectText: numEl.textContent })
      return
    }
    onInteract({ lineIndex, offset: offsetInPreviewLine(p, e) })
  }

  return (
    <div className="np-editor">
      <div
        className="np-paper np-compact cursor-text"
        aria-label="Notebook preview"
        onClick={handleClick}
      >
        {demoId === "physics" ? (
          <>
            <p className="np-heading"><span className="np-marker"># </span>Projectile motion</p>
            <p><Var>v0</Var> = <Num>24</Num></p>
            <p><Var>theta</Var> = <Num>38</Num> deg</p>
            <p><Var>g</Var> = <Num>{n("9.81")}</Num></p>
            <p>{"\u00a0"}</p>
            <p><Var>flight</Var> = <Num>2</Num> * <Var>v0</Var> * sin(<Var>theta</Var>) / <Var>g</Var> <Arrow /><Answer>{n("3.0124")}</Answer></p>
            <p><Var>range</Var> = <Var>v0</Var> * cos(<Var>theta</Var>) * <Var>flight</Var> <Arrow /><Answer>{n("56.9715")}</Answer></p>
            <p><Var>peak</Var> = (<Var>v0</Var> * sin(<Var>theta</Var>))^<Num>2</Num> / (<Num>2</Num> * <Var>g</Var>) <Arrow /><Answer>{n("11.1278")}</Answer></p>
          </>
        ) : demoId === "algebra" ? (
          <>
            <p className="np-heading"><span className="np-marker"># </span>Solving &amp; calculus</p>
            <p><Fn>f</Fn>(x) = x^<Num>2</Num> - <Num>5</Num>x + <Num>6</Num></p>
            <p><Fn>f</Fn>(<Num>4</Num>) <Arrow /><Answer>2</Answer></p>
            <p>{"\u00a0"}</p>
            <p>solve(&quot;x^2 - 5x + 6 = 0&quot;{sep}&quot;x&quot;) <Arrow /><Answer>x = 2 or x = 3</Answer></p>
            <p>deriv(<Fn>f</Fn>{sep}<Num>{n("2.5")}</Num>) <Arrow /><Answer>0</Answer></p>
            <p>integrate(<Fn>f</Fn>{sep}<Num>0</Num>{sep}<Num>3</Num>) <Arrow /><Answer>{n("4.5")}</Answer></p>
          </>
        ) : demoId === "stats" ? (
          <>
            <p className="np-heading"><span className="np-marker"># </span>Pendulum lab</p>
            <p><Var>trials</Var> = [<Num>{n("9.78")}</Num>{sep}<Num>{n("9.84")}</Num>{sep}<Num>{n("9.81")}</Num>{sep}<Num>{n("9.79")}</Num>{sep}<Num>{n("9.83")}</Num>]</p>
            <p><Var>avg</Var> = mean(<Var>trials</Var>) <Arrow /><Answer>{n("9.81")}</Answer></p>
            <p><Var>spread</Var> = stdev(<Var>trials</Var>) <Arrow /><Answer>{n("0.0228")}</Answer></p>
            <p><Var>err</Var> = abs(<Var>avg</Var> - <Num>{n("9.81")}</Num>) / <Num>{n("9.81")}</Num> * <Num>100</Num> <Arrow /><Answer>0</Answer></p>
            <p>{"\u00a0"}</p>
            <p className="np-note">Measured gravity averaged <span className="np-inline-val">{n("9.81")}</span>.</p>
          </>
        ) : (
          <>
            <p className="np-heading"><span className="np-marker"># </span>Pizza night</p>
            <p><Var>pizzas</Var> = <Num>3</Num></p>
            <p><Var>slices</Var> = <Var>pizzas</Var> * <Num>8</Num> <Arrow /><Answer>{n("24")}</Answer></p>
            <p><Var>friends</Var> = <Num>5</Num></p>
            <p><Var>each</Var> = <Var>slices</Var> / <Var>friends</Var> <Arrow /><Answer>{n("4.8")}</Answer></p>
            <p>{"\u00a0"}</p>
            <p><Var>price</Var> = <Num>{n("14.50")}</Num></p>
            <p><Var>cost</Var> = <Var>pizzas</Var> * <Var>price</Var> <Arrow /><Answer>{n("43.5")}</Answer></p>
            <p><Var>cost</Var> / <Var>friends</Var> <Arrow /><Answer>{n("8.7")}</Answer></p>
          </>
        )}
      </div>
    </div>
  )
}

export function LiveDemo() {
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
            <PreviewLines
              demoId={activeTab}
              decimal={decimal}
              onInteract={handlePreviewInteract}
            />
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
