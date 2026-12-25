"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Check, Copy, Download, FileCode2, Printer, Sigma } from "lucide-react"
import { cn } from "@/lib/utils"
import type { PreviewLine } from "./demos"

type ExportActionId = "answers" | "latex" | "tex" | "print"

const ANSWERS_TEXT = "r = 5\narea = pi * r^2 => ≈ 78.5398"
const LATEX_TEXT = "\\begin{align*}\nr &= 5 \\\\\n\\mathrm{area} &= \\pi \\times r^{2} \\approx 78.5398\n\\end{align*}"
const TEX_FILE = [
  "\\documentclass{article}",
  "\\usepackage{amsmath}",
  "\\begin{document}",
  "\\section*{Circle area}",
  LATEX_TEXT,
  "\\end{document}",
  "",
].join("\n")

const ITEMS: {
  id: ExportActionId
  icon: typeof Copy
  label: string
  destination: string
}[] = [
  {
    id: "answers",
    icon: Copy,
    label: "Copy with answers",
    destination: "Notes · Slack",
  },
  {
    id: "latex",
    icon: Sigma,
    label: "Copy notebook as LaTeX",
    destination: "main.tex",
  },
  {
    id: "tex",
    icon: FileCode2,
    label: "Download as LaTeX (.tex)",
    destination: "circle-area.tex",
  },
  {
    id: "print",
    icon: Printer,
    label: "Preview printed work",
    destination: "Print preview",
  },
]

function downloadTex(filename: string, contents: string) {
  const blob = new Blob([contents], { type: "application/x-tex;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function ExportDemo({ lines }: { lines: PreviewLine[] }) {
  const [active, setActive] = useState<ExportActionId>("latex")
  const [menuOpen, setMenuOpen] = useState(true)
  const [workShown, setWorkShown] = useState(false)
  const [feedback, setFeedback] = useState<{ id: ExportActionId; label: string } | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const copyFieldRef = useRef<HTMLTextAreaElement>(null)
  const requestRef = useRef(0)

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const flash = (id: ExportActionId, label: string) => {
    clearTimeout(timerRef.current)
    setFeedback({ id, label })
    timerRef.current = setTimeout(() => setFeedback(null), 1800)
  }

  const run = async (id: ExportActionId) => {
    const request = ++requestRef.current
    setActive(id)
    setFeedback(null)
    if (id === "print") {
      setWorkShown((shown) => !shown)
      return
    }
    if (id === "tex") {
      downloadTex("circle-area.tex", TEX_FILE)
      flash(id, "Download started")
      return
    }

    // A permission prompt can outlive the action that opened it.
    const text = id === "answers" ? ANSWERS_TEXT : LATEX_TEXT
    const copied = await copyText(text)
    if (request !== requestRef.current || !dialogRef.current) return
    if (copied) {
      flash(id, id === "answers" ? "Answers copied" : "LaTeX copied")
    } else if (copyFieldRef.current) {
      // The abbreviated preview omits the LaTeX environment. Offer the exact
      // clipboard payload, selected and ready for the browser's Copy command.
      copyFieldRef.current.value = text
      dialogRef.current.showModal()
      copyFieldRef.current.focus()
      copyFieldRef.current.select()
    }
  }

  const openMenu = (index: number) => {
    setMenuOpen(true)
    requestAnimationFrame(() => buttonRefs.current[index]?.focus())
  }

  const closeMenu = () => {
    requestRef.current++
    setMenuOpen(false)
    triggerRef.current?.focus()
  }

  const handleMenuKeyDown = (index: number, e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Escape") {
      e.preventDefault()
      closeMenu()
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const nextIndex = (index + (e.key === "ArrowDown" ? 1 : -1) + ITEMS.length) % ITEMS.length
      buttonRefs.current[nextIndex]?.focus()
    }
  }

  const current = ITEMS.find((item) => item.id === active) ?? ITEMS[1]

  return (
    <div className="mx-auto w-full max-w-[540px]">
      {/* The notebook, with its interactive Export menu */}
      <div className="relative rounded-xl bg-card shadow-(--elevation-paper)">
        <div className="flex h-11 items-center gap-2 border-b border-border/70 px-4">
          <span className="flex-1 text-[13px] font-semibold text-foreground">Circle area</span>
          <button
            type="button"
            ref={triggerRef}
            aria-label={menuOpen ? "Hide export menu" : "Open export menu"}
            aria-expanded={menuOpen}
            onClick={() => (menuOpen ? closeMenu() : openMenu(0))}
            onKeyDown={(event) => {
              if (event.key === "Escape" && menuOpen) closeMenu()
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                openMenu(event.key === "ArrowDown" ? 0 : ITEMS.length - 1)
              }
            }}
            className={cn(
              "press grid size-8 place-items-center rounded-md text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11",
              menuOpen ? "bg-accent" : "hover:bg-accent/70",
            )}
          >
            <Download className="size-3.5" aria-hidden />
          </button>
        </div>

        <div className="np-sheet rounded-b-xl px-5 pb-4 pt-3 sm:min-h-40 sm:pointer-coarse:min-h-48">
          <div className="np-editor">
            <div className="np-paper np-compact">
              {lines.map((line, i) => (
                <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
              ))}
            </div>
          </div>
          {workShown && (
            <div className="mt-2 inline-flex flex-col gap-0.5 rounded-lg border border-border/70 bg-paper/95 px-3 py-2 font-mono text-[12px] leading-5 text-muted-foreground shadow-xs">
              <span>
                <span className="text-foreground/70">area</span> = π × 5²
              </span>
              <span>
                <span className="opacity-60">=</span> 25 × π <span className="opacity-60">≈</span>{" "}
                <span className="font-semibold text-foreground">78.5398</span>
              </span>
            </div>
          )}
        </div>

        {menuOpen && (
          <div
            role="group"
            aria-label="Export options"
            className="relative z-10 mx-3 mb-3 overflow-hidden rounded-xl bg-popover p-1 text-[13px] text-popover-foreground shadow-(--elevation-popover) sm:absolute sm:right-2 sm:top-10 sm:m-0 sm:w-60"
          >
            {ITEMS.map(({ id, icon: Icon, label }, index) => {
              const isSelected = active === id
              const isDone = feedback?.id === id
              return (
                <button
                  key={id}
                  ref={(el) => {
                    buttonRefs.current[index] = el
                  }}
                  type="button"
                  aria-expanded={id === "print" ? workShown : undefined}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setActive(id)
                  }}
                  onFocus={() => setActive(id)}
                  onClick={() => void run(id)}
                  onKeyDown={(e) => handleMenuKeyDown(index, e)}
                  className={cn(
                    "press flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                    isSelected ? "bg-accent text-foreground" : "text-popover-foreground hover:bg-accent/70",
                  )}
                >
                  {isDone ? (
                    <Check className="size-4 shrink-0 text-[color:var(--def-ink)]" aria-hidden />
                  ) : (
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* …and where it lands: instant live preview of the hovered/clicked format. */}
      <div className="relative mx-4 -mt-px rounded-b-xl border border-t-0 border-border bg-secondary/60 px-4 pb-3 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
            {current.destination}
          </span>
          <button
            type="button"
            aria-expanded={active === "print" ? workShown : undefined}
            onClick={() => void run(active)}
            className="press min-h-7 shrink-0 cursor-pointer rounded px-2 font-mono text-xs pointer-coarse:min-h-11 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {active === "tex" ? "Download" : active === "print" ? (workShown ? "Hide work" : "Show work") : "Copy"}
          </button>
        </div>

        <pre className="mt-1 min-h-[3rem] overflow-x-auto font-mono text-[11.5px] sm:text-[12.5px] leading-6 text-foreground">
          {active === "answers" && (
            <>
              <span className="text-muted-foreground">r = 5</span>
              {"\n"}
              {"area = pi * r^2 "}
              <span className="text-muted-foreground">{"=> ≈"}</span>{" "}
              <span className="font-semibold text-foreground">78.5398</span>
            </>
          )}
          {active === "latex" && (
            <>
              <span className="text-muted-foreground">{"r = 5"}</span>
              {"\n"}
              <span className="text-[color:var(--fn-ink)]">{"\\mathrm"}</span>
              {"{area} = "}
              <span className="text-[color:var(--fn-ink)]">{"\\pi"}</span>{" "}
              <span className="text-[color:var(--fn-ink)]">{"\\times"}</span>
              {" r^{2} "}
              <span className="text-[color:var(--fn-ink)]">{"\\approx"}</span>
              {" 78.5398"}
            </>
          )}
          {active === "tex" && (
            <>
              <span className="text-[color:var(--fn-ink)]">{"\\documentclass"}</span>
              {"{article}"}
              {"\n"}
              <span className="text-[color:var(--fn-ink)]">{"\\usepackage"}</span>
              {"{amsmath} "}
              <span className="text-muted-foreground">{"% r = 5, area ≈ 78.5398"}</span>
            </>
          )}
          {active === "print" && (
            <>
              {"area = π × r² = π × 5²"}
              {"\n"}
              <span className="text-muted-foreground">{"     = 25 × π ≈ "}</span>
              <span className="font-semibold text-foreground">78.5398</span>
            </>
          )}
        </pre>
      </div>

      <p className="mt-2 text-center text-xs text-muted-foreground">
        <span role="status" className="font-medium text-[color:var(--def-ink)]">
          {feedback?.label}
        </span>
        {!feedback && (
          <>
            <span className="pointer-coarse:hidden">Hover to preview · click any option to try it</span>
            <span className="hidden pointer-coarse:inline">Tap an option to try it</span>
          </>
        )}
      </p>

      <dialog
        ref={dialogRef}
        aria-labelledby="export-copy-title"
        aria-describedby="export-copy-help"
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl bg-popover p-5 text-popover-foreground shadow-(--elevation-popover) backdrop:bg-black/30"
      >
        <h3 id="export-copy-title" className="font-semibold">
          Copy manually
        </h3>
        <p id="export-copy-help" className="mt-1 text-sm text-muted-foreground">
          Clipboard access is unavailable. Use your browser’s Copy command on the selected text.
        </p>
        <textarea
          ref={copyFieldRef}
          aria-label="Text to copy"
          readOnly
          rows={5}
          className="mt-4 block w-full resize-none rounded-md border border-border bg-paper p-3 font-mono text-base focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        />
        <form method="dialog" className="mt-4 flex justify-end">
          <button
            type="submit"
            className="press min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          >
            Close
          </button>
        </form>
      </dialog>
    </div>
  )
}
