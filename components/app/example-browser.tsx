"use client"

import { ChevronDown } from "lucide-react"
import { useRef, useState } from "react"
import type { CustomFunctionDefinition } from "@/lib/calculator"
import { searchExamples, type CheatExample } from "@/lib/notebook/cheatsheet"
import { prepareExample } from "@/lib/notebook/example-insertion"
import { getNumberStyle, localizeSource } from "@/lib/notebook/locale"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function ExampleBrowser({ onInsert, onGraph, onBackup, variables, functions }: {
  onInsert: (code: string) => void
  onGraph: () => void
  onBackup: () => void
  variables: Record<string, unknown>
  functions: Record<string, CustomFunctionDefinition>
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const backToExamples = () => {
    searchRef.current?.scrollIntoView({block: "start"})
    searchRef.current?.focus({preventScroll: true})
  }
  const limitsRef = useRef<HTMLDetailsElement>(null)
  const storageRef = useRef<HTMLElement>(null)
  const [query, setQuery] = useState("")
  const sections = searchExamples(query)
  const resultCount = sections.reduce((count, section) => count + section.examples.length, 0)
  const names = Object.keys(variables).filter((name) => typeof variables[name] === "number" && Number.isFinite(variables[name])).slice(0, 2)
  const example = ({ code, note }: CheatExample) => {
    const prepared = prepareExample(code, [...Object.keys(variables), ...Object.keys(functions)])
    return (
      <button type="button" onClick={() => onInsert(prepared.code)} className="press group min-h-11 w-full rounded-xl border bg-paper px-3 py-3 text-left hover:border-primary/40">
        <code className="block whitespace-pre-wrap break-words font-mono text-[13px] leading-5 text-ink">{localizeSource(prepared.code)}</code>
        <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{note} · add to notebook</span>
        {prepared.renamed.length > 0 && <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">Uses {prepared.renamed.map((name) => name.to).join(", ")} to keep your existing values.</span>}
      </button>
    )
  }
  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="example-search" className="mb-2 block text-sm font-medium">What would you like to calculate?</label>
        <Input ref={searchRef} id="example-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Try discount, average, convert…" autoComplete="off" spellCheck={false} className="min-h-11" />
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Choose an example to add editable math at your cursor.</p>
        <div className="flex flex-wrap gap-x-4">
          <Button variant="link" className="min-h-11 px-0 text-xs" onClick={() => {
            const details = limitsRef.current
            if (!details) return
            details.open = true
            details.scrollIntoView({block: "start"})
            details.querySelector("summary")?.focus({preventScroll: true})
          }}>Calculation limits</Button>
          <Button variant="link" className="min-h-11 px-0 text-xs" onClick={() => {
            storageRef.current?.scrollIntoView({block: "start"})
            storageRef.current?.focus({preventScroll: true})
          }}>Saving and sharing</Button>
        </div>
      </div>
      <details className="rounded-xl border bg-paper px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">How to write math<ChevronDown className="ml-auto size-4" aria-hidden /></summary>
        <div className="space-y-3 pb-4 text-sm leading-relaxed text-muted-foreground">
          <p>End a calculation with <code className="text-foreground">=&gt;</code> to show its answer. Select the answer to see the work.</p>
          <p>Use <code className="text-foreground">price = 12</code> to name a value, then reuse it below. Write <code className="text-foreground">==</code> to compare two values.</p>
          <p>Write notes as words, or start any note with <code className="text-foreground">//</code>. Start headings with <code className="text-foreground">#</code>. Press Enter for a new line.</p>
          <p>{getNumberStyle().decimal === "," ? "Use a decimal comma (3,5) and semicolons between arguments: round(3,14159; 2)." : "Use a decimal point (3.5) and commas between arguments: round(3.14159, 2)."} Change this in the notebook menu’s decimal setting.</p>
        </div>
      </details>
      {!query.trim() && (names.length === 2 || Object.values(functions).some((f) => f.params.length === 1)) && <section className="space-y-2">
        <h3 className="text-sm font-semibold">For this notebook</h3>
        {names.length === 2 && example({code: `${names[0]} + ${names[1]} =>`, note: "Reuse values you've already named"})}
        {Object.values(functions).some((f) => f.params.length === 1) && <Button variant="outline" className="min-h-11 w-full" onClick={onGraph}>Graph your function</Button>}
      </section>}
      {query.trim() && sections.length > 0 && <p role="status" className="text-xs text-muted-foreground">{resultCount} {resultCount === 1 ? "example" : "examples"} found</p>}
      {sections.length === 0 && <div className="space-y-2 text-sm">
        <p role="status" className="text-muted-foreground">No examples match “{query}”. Try a task such as average or discount.</p>
        <Button variant="outline" className="min-h-11" onClick={() => { setQuery(""); backToExamples() }}>Show all examples</Button>
      </div>}
      {sections.map((section) => {
        const examples = <ul className="space-y-2">{section.examples.map((ex) => <li key={ex.code}>{example(ex)}</li>)}</ul>
        return section.advanced && !query.trim() ? (
          <details key={section.title} className="rounded-xl border px-3">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-medium">{section.title}<span className="text-xs font-normal text-muted-foreground">{section.examples.length} examples</span><ChevronDown className="size-4 shrink-0" aria-hidden /></summary>
            <div className="pb-3">{examples}</div>
          </details>
        ) : <section key={section.title} className="space-y-2"><h3 className="text-sm font-semibold">{section.title}</h3>{examples}</section>
      })}
      <details ref={limitsRef} className="rounded-xl border bg-paper px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Limits and accuracy<ChevronDown className="ml-auto size-4" aria-hidden /></summary>
        <div className="space-y-3 pb-4 text-sm leading-relaxed text-muted-foreground">
          <p>Answers use floating-point numbers and are rounded for display. Calculus and non-polynomial equation solving use numerical approximations; a solver may not find every root.</p>
          <p>Trigonometric functions use radians. You can also write <code className="text-foreground">sin(30 deg)</code>. Currency conversions use fixed example rates, not live rates.</p>
          <p>Only supported units and operations calculate. Import a local CSV file (up to 80 KB) from the notebook menu to get a table preview and editable statistics. Use unique column headers and at least two columns. Remote CSV files and network requests are unavailable. Very large calculations stop at an execution limit.</p>
          <p>Local photos can be PNG, JPEG, GIF, or WebP, up to 20 MB and 16 megapixels. Unverifiable photos in older backups are kept for recovery.</p>
          <Button variant="link" className="min-h-11 px-0" onClick={backToExamples}>Back to examples</Button>
        </div>
      </details>
      <section ref={storageRef} tabIndex={-1} aria-label="Saving and sharing" className="space-y-3 rounded-xl border bg-paper p-3">
        <h3 className="text-sm font-semibold">Keep a copy of your work</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">Notebooks and photos stay in this browser, with no cloud sync. Clearing site data removes them. A backup includes all notebooks and local photos; share links carry notebook text only.</p>
        <Button variant="outline" className="min-h-11 w-full" onClick={onBackup}>Download a backup</Button>
        <Button variant="link" className="min-h-11 px-0" onClick={backToExamples}>Back to examples</Button>
      </section>
    </div>
  )
}
