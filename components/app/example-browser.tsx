"use client"

import { ChevronDown, Plus, Search } from "lucide-react"
import { useRef, useState } from "react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { CHEATSHEET, searchExamples, type CheatExample } from "@/lib/notebook/cheatsheet"
import { prepareExample } from "@/lib/notebook/example-insertion"
import { getNumberStyle, localizeSource } from "@/lib/notebook/locale"
import { SymbolPalette } from "./symbol-palette"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const STARTER_NOTES = new Set(["25% off", "Convert distance", "Average"])
const STARTER_EXAMPLES = CHEATSHEET.flatMap((section) => section.examples).filter((example) =>
  STARTER_NOTES.has(example.note),
)

export function ExampleBrowser({
  onInsert,
  onGraph,
  onInsertText,
  onBackup,
  variables,
  functions,
}: {
  onInsert: (code: string) => void
  onInsertText?: (text: string, caretOffset?: number) => void
  onGraph: () => void
  onBackup: () => void
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const backToExamples = () => {
    searchRef.current?.scrollIntoView({ block: "start" })
    searchRef.current?.focus({ preventScroll: true })
  }
  const limitsRef = useRef<HTMLDetailsElement>(null)
  const storageRef = useRef<HTMLElement>(null)
  const [query, setQuery] = useState("")
  const searching = query.trim().length > 0
  const sections = searchExamples(query)
  const resultCount = sections.reduce((count, section) => count + section.examples.length, 0)
  const names = Object.keys(variables)
    .filter((name) => typeof variables[name] === "number" && Number.isFinite(variables[name]))
    .slice(0, 2)

  const exampleRow = ({ code, note }: CheatExample) => {
    const prepared = prepareExample(code, [...Object.keys(variables), ...Object.keys(functions)])
    return (
      <button
        type="button"
        onClick={() => onInsert(prepared.code)}
        className="press group flex min-h-11 w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/55"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-5 text-foreground">{note}</span>
          <code className="mt-0.5 block whitespace-pre-wrap break-words font-mono text-xs leading-5 text-muted-foreground">
            {localizeSource(prepared.code)}
          </code>
          <span className="sr-only"> · add to notebook</span>
          {prepared.renamed.length > 0 && (
            <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
              Uses {prepared.renamed.map((name) => name.to).join(", ")} to keep your existing values.
            </span>
          )}
        </span>
        <Plus
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
        />
      </button>
    )
  }

  const writingTools = (
    <div className="rounded-xl border border-border/70">
      {onInsertText && <SymbolPalette onInsertText={onInsertText} />}

      <details className="group px-3.5 sm:border-t sm:border-border/60">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
          How to write math
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="space-y-2.5 border-t border-border/60 pb-3.5 pt-3 text-xs leading-relaxed text-muted-foreground">
          <p>
            End a calculation with{" "}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-foreground">=&gt;</code> to show its
            answer. Select the answer to see the work.
          </p>
          <p>
            Use <code className="rounded bg-secondary px-1 py-0.5 font-mono text-foreground">price = 12</code> to name a
            value, then reuse it below. Write{" "}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-foreground">==</code> to compare two
            values.
          </p>
          <p>
            Write notes as words, or start any note with{" "}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-foreground">//</code>. Start headings with{" "}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-foreground">#</code>. Press Enter for a new
            line.
          </p>
          <p>
            Type <code>fraction</code> then press Tab to insert a fraction template. Use Tab or the arrow keys to move
            between the numerator and denominator.
          </p>
          <p>
            {getNumberStyle().decimal === ","
              ? "Use a decimal comma (3,5) and semicolons between arguments: round(3,14159; 2)."
              : "Use a decimal point (3.5) and commas between arguments: round(3.14159, 2)."}{" "}
            Change this in the notebook menu’s decimal setting.
          </p>
        </div>
      </details>
    </div>
  )

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="example-search" className="mb-1.5 block text-xs font-medium text-muted-foreground">
          What would you like to calculate?
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            id="example-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try discount, average, convert…"
            autoComplete="off"
            spellCheck={false}
            className="min-h-10 border-border/70 bg-paper pl-8 text-base shadow-none sm:text-sm"
          />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-4">
          <Button
            variant="link"
            className="min-h-10 px-0 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => {
              const details = limitsRef.current
              if (!details) return
              details.open = true
              details.scrollIntoView({ block: "start" })
              details.querySelector("summary")?.focus({ preventScroll: true })
            }}
          >
            Calculation limits
          </Button>
          <Button
            variant="link"
            className="min-h-10 px-0 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => {
              storageRef.current?.scrollIntoView({ block: "start" })
              storageRef.current?.focus({ preventScroll: true })
            }}
          >
            Saving and sharing
          </Button>
        </div>
      </div>

      {!query.trim() && (names.length === 2 || Object.values(functions).some((f) => f.params.length === 1)) && (
        <section className="space-y-2">
          <h2 className="px-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            For this notebook
          </h2>
          {names.length === 2 && (
            <div className="overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)">
              {exampleRow({ code: `${names[0]} + ${names[1]} =>`, note: "Reuse values you've already named" })}
            </div>
          )}
          {Object.values(functions).some((f) => f.params.length === 1) && (
            <Button variant="outline" className="min-h-10 w-full bg-paper hover:bg-accent/60" onClick={onGraph}>
              Graph your function
            </Button>
          )}
        </section>
      )}

      {query.trim() && sections.length > 0 && (
        <p role="status" className="px-0.5 text-xs text-muted-foreground">
          {resultCount} {resultCount === 1 ? "example" : "examples"} found
        </p>
      )}

      {sections.length === 0 && (
        <div className="space-y-3 rounded-xl border border-dashed border-border bg-paper/50 p-4 text-sm">
          <p role="status" className="text-muted-foreground">
            No examples match “{query}”. Try a task such as average or discount.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="min-h-10 bg-paper"
            onClick={() => {
              setQuery("")
              backToExamples()
            }}
          >
            Show all examples
          </Button>
        </div>
      )}

      {!searching && (
        <>
          <ul
            aria-label="Popular examples"
            className="divide-y divide-border/60 overflow-hidden rounded-xl bg-paper shadow-(--elevation-subtle)"
          >
            {STARTER_EXAMPLES.map((example) => (
              <li key={example.code}>{exampleRow(example)}</li>
            ))}
          </ul>
          {writingTools}
        </>
      )}

      {sections.map((section) => {
        const list = (
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl bg-paper">
            {section.examples.map((example) => (
              <li key={example.code}>{exampleRow(example)}</li>
            ))}
          </ul>
        )
        return searching ? (
          <section key={section.title} className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{section.title}</h2>
            {list}
          </section>
        ) : (
          <details key={section.title} className="group rounded-xl bg-paper/70 px-3.5">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
              {section.title}
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="-mx-3.5 border-t border-border/60">{list}</div>
          </details>
        )
      })}

      <details ref={limitsRef} className="group rounded-xl bg-paper px-3.5 shadow-(--elevation-subtle)">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
          Limits and accuracy
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="space-y-2.5 border-t border-border/60 pb-3.5 pt-3 text-xs leading-relaxed text-muted-foreground">
          <p>
            Basic arithmetic keeps fractions and decimals exact when you reuse named values, including entries in lists
            and small matrices. For example, <code>sqrt(1/9)</code> stays <code>1/3</code>. Supported formulas keep π,
            e, roots, and logarithms symbolic. Try storing <code>e^3</code> in a variable and taking its natural log.
            Open a rounded answer to see its exact form when it fits. MathPad retries supported calculations with more
            digits when nearly equal values cancel. Calculus and non-polynomial equation solving use numerical
            approximations, and a solver may miss roots.
          </p>
          <p>
            Trigonometric functions use radians. You can also write <code className="text-foreground">sin(30 deg)</code>
            . Currency conversions use fixed example rates, not live rates.
          </p>
          <p>
            Only supported units and operations calculate. Import a local CSV file (up to 80 KB) from the notebook menu
            to get a table preview and editable statistics. Use unique column headers and at least two columns. Remote
            CSV files and network requests are unavailable. Very large calculations stop at an execution limit.
          </p>
          <p>
            Local photos can be PNG, JPEG, GIF, or WebP, up to 20 MB and 16 megapixels. Unverifiable photos in older
            backups are kept for recovery.
          </p>
          <Button
            variant="link"
            className="min-h-10 px-0 text-xs text-muted-foreground hover:text-foreground"
            onClick={backToExamples}
          >
            Back to examples
          </Button>
        </div>
      </details>

      <section
        ref={storageRef}
        tabIndex={-1}
        aria-label="Saving and sharing"
        className="space-y-3 rounded-xl bg-paper p-3.5 shadow-(--elevation-subtle)"
      >
        <h2 className="text-sm font-semibold text-foreground">Keep a copy of your work</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Notebooks and photos stay in this browser, with no cloud sync. Clearing site data removes them. A backup
          includes all notebooks and local photos; share links carry notebook text only.
        </p>
        <Button variant="outline" className="min-h-10 w-full bg-background/60 hover:bg-accent/60" onClick={onBackup}>
          Download a backup
        </Button>
        <Button
          variant="link"
          className="min-h-10 px-0 text-xs text-muted-foreground hover:text-foreground"
          onClick={backToExamples}
        >
          Back to examples
        </Button>
      </section>
    </div>
  )
}
