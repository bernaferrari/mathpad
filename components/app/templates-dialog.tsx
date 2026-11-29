"use client"

import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Calculator,
  FlaskConical,
  Sigma,
  Target,
  Triangle,
  Wallet,
  type LucideIcon,
} from "lucide-react"
import { TEMPLATES, type Template } from "@/lib/notebook/templates"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const TEMPLATE_ICONS: Record<string, LucideIcon> = {
  welcome: BookOpen,
  projectile: Target,
  grades: BarChart3,
  budget: Wallet,
  geometry: Triangle,
  algebra: Sigma,
  gas: FlaskConical,
  units: ArrowLeftRight,
  calculus: Calculator,
  "symbolic-cas": Calculator,
}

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
          <DialogTitle className="font-display text-2xl font-semibold tracking-[-0.015em]">
            Start from a template
          </DialogTitle>
          <DialogDescription>Each one opens as a new notebook you can edit freely.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {TEMPLATES.map((t) => {
            const Icon = TEMPLATE_ICONS[t.id] ?? BookOpen
            return (
              <li key={t.id}>
                <button
                  onClick={() => onPick(t)}
                  className="press group flex h-full w-full items-start gap-3.5 rounded-xl bg-paper p-3.5 text-left shadow-(--elevation-subtle) transition-shadow hover:shadow-(--elevation-subtle-hover)"
                >
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground transition-colors group-hover:text-foreground"
                    aria-hidden
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                      {t.subject}
                    </span>
                    <span className="mt-0.5 block text-[14.5px] font-semibold text-foreground">{t.title}</span>
                    <span className="mt-0.5 block text-pretty text-xs leading-relaxed text-muted-foreground">
                      {t.description}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
