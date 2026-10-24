"use client"

import { TEMPLATES, type Template } from "@/lib/notebook/templates"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (template: Template) => void
}

export function TemplatesDialog({ open, onOpenChange, onPick }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-semibold">Start from a template</DialogTitle>
          <DialogDescription>Each one opens as a new notebook you can change freely.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {TEMPLATES.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => onPick(t)}
                className="press flex h-full w-full items-start gap-3 rounded-xl border bg-card p-3.5 text-left hover:border-primary/40 hover:bg-accent/50"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-xl" aria-hidden>
                  {t.emoji}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">{t.subject}</span>
                  <span className="block font-semibold">{t.title}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{t.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
