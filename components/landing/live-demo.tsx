"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { MousePointerClick, MoveHorizontal, RotateCcw } from "lucide-react"
import dynamic from "next/dynamic"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"

const NotebookEditor = dynamic(() => import("@/components/editor/notebook-editor").then(m => m.NotebookEditor), {ssr: false, loading: () => <div className="h-[310px]" aria-busy="true" />})
import { applyDecimalPreference, localizeSource, readDecimalPreference } from "@/lib/notebook/locale"

const demoSource = (pizzas: number) => `# Pizza night
pizzas = ${pizzas}
slices = pizzas * 8 =>
friends = 5
each = slices / friends =>

price = 14.50
cost = pizzas * price =>
cost / friends =>`

const demoText = (pizzas: number) => localizeSource(demoSource(pizzas))

const PIZZAS_LINE = 1
const EACH_LINE = 4

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      clearTimeout(t)
      reject(new DOMException("aborted", "AbortError"))
    })
  })

/**
 * A real, editable notebook. When it first scrolls into view, a cursor drags
 * a number and opens an answer's work — then hands control to the visitor.
 */
export function LiveDemo() {
  // Numbers in the visitor's own style (3.5 or 3,5), before the editor mounts.
  useState(() => applyDecimalPreference(readDecimalPreference(), false))

  const editorRef = useRef<NotebookEditorHandle>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const cursorRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [previewText, setPreviewText] = useState(demoSource(3))
  useEffect(() => setPreviewText(demoText(3)), [])
  const [activated, setActivated] = useState(false)
  const [editorLoaded, setEditorLoaded] = useState(false)
  const [played, setPlayed] = useState(false)

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    cursorRef.current?.setAttribute("data-visible", "false")
  }, [])

  const play = useCallback(async () => {
    const box = boxRef.current
    const cursor = cursorRef.current
    const editor = editorRef.current
    if (!box || !cursor || !editor) return
    stop()
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller

    // Where things are, relative to the demo box.
    const center = (el: Element | null | undefined) => {
      if (!el) return null
      const b = box.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2 }
    }
    const line = (i: number) => box.querySelectorAll(".np-paper > p")[i]
    const moveTo = (p: { x: number; y: number }, ms: number) => {
      cursor.style.transitionDuration = `${ms}ms`
      cursor.style.transform = `translate(${p.x}px, ${p.y}px)`
    }

    try {
      editor.setText(demoText(3))
      setPlayed(true)
      await wait(50, signal)
      const start = { x: box.clientWidth * 0.82, y: box.clientHeight * 0.9 }
      cursor.style.transitionDuration = "0ms"
      cursor.style.transform = `translate(${start.x}px, ${start.y}px)`
      cursor.setAttribute("data-visible", "true")
      await wait(400, signal)

      // 1. Drag "pizzas" from 3 to 6 — every answer follows.
      const num = center(line(PIZZAS_LINE)?.querySelector("[data-np-num]:not(.np-raw-hidden)"))
      if (!num) return
      moveTo(num, 900)
      await wait(1000, signal)
      cursor.setAttribute("data-pressed", "true")
      for (let p = 4; p <= 6; p++) {
        await wait(380, signal)
        moveTo({ x: num.x + (p - 3) * 22, y: num.y }, 300)
        editor.setText(demoText(p))
      }
      await wait(350, signal)
      cursor.setAttribute("data-pressed", "false")
      await wait(700, signal)

      // 2. Click an answer — its work unfolds.
      const answer = center(line(EACH_LINE)?.querySelector("[data-np-answer]"))
      if (!answer) return
      moveTo(answer, 800)
      await wait(950, signal)
      cursor.setAttribute("data-pressed", "true")
      await wait(140, signal)
      editor.toggleWork(EACH_LINE)
      cursor.setAttribute("data-pressed", "false")
      await wait(1600, signal)
      cursor.setAttribute("data-visible", "false")
    } catch {
      // aborted by the visitor
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [stop])

  // Play once, the first time the demo is mostly on screen.
  useEffect(() => {
    if (!editorLoaded || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const box = boxRef.current
    if (!box) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          io.disconnect()
          timer = setTimeout(() => void play(), 700)
        }
      },
      { threshold: 0.6 },
    )
    io.observe(box)
    return () => {
      io.disconnect()
      clearTimeout(timer)
      stop()
    }
  }, [play, stop, editorLoaded])

  return (
    <div className="relative">
      <div
        ref={boxRef}
        // Any touch from the visitor takes over immediately.
        onPointerDownCapture={stop}
        onKeyDownCapture={stop}
        className="np-sheet relative rounded-2xl border px-6 py-7 shadow-[0_1px_0_var(--border),0_30px_80px_-40px_oklch(0.3_0.08_262/45%)] sm:px-10 sm:py-9"
      >
        {!activated ? <div className="np-editor"><div className="np-paper np-compact" aria-label="Notebook preview">
          {previewText.split("\n").map((line, i) => <p key={i} className={i === 0 ? "np-heading" : undefined}>{line || "\u00a0"}{i === 4 && <span className="np-answer"><span className="np-answer-value">4.8</span></span>}</p>)}
          <button className="press mt-4 rounded-lg bg-primary px-4 py-2 font-sans text-sm font-medium text-primary-foreground" onClick={() => setActivated(true)}>Try the live notebook</button>
        </div></div> : <NotebookEditor
          onReady={() => setEditorLoaded(true)}
          ref={editorRef}
          compact
          docKey="demo"
          initialText={demoText(3)}
          onChange={() => {}}
          onEvaluate={() => {}}
        />}
        <div ref={cursorRef} className="demo-cursor" data-visible="false" aria-hidden>
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path
              d="M4 2.5l15 9.2-6.6 1.4 3.9 6.9-2.6 1.5-3.9-6.9L5 19.5z"
              fill="var(--foreground)"
              stroke="var(--background)"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <MoveHorizontal className="size-4 text-[color:var(--num-ink)]" />
          Drag an underlined number
        </span>
        <span className="flex items-center gap-1.5">
          <MousePointerClick className="size-4 text-[color:var(--highlight-ink)]" />
          Click a yellow answer to see the work
        </span>
        {played && (
          <button
            onClick={() => void play()}
            className="press flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:text-foreground"
          >
            <RotateCcw className="size-3.5" />
            Replay
          </button>
        )}
      </div>
    </div>
  )
}
