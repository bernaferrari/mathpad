"use client"

import {
  BookOpen,
  Copy,
  CopyPlus,
  Download,
  FileCode2,
  FileText,
  FolderInput,
  HardDriveDownload,
  Hash,
  ImagePlus,
  LayoutGrid,
  LineChart,
  Link2,
  ListTree,
  Pencil,
  Moon,
  Plus,
  Printer,
  Sigma,
  Variable,
  Workflow,
} from "lucide-react"
import type { Notebook } from "@/lib/notebook/storage"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"

export type CommandAction =
  | "new"
  | "templates"
  | "share"
  | "copy"
  | "copy-latex"
  | "copy-line-latex"
  | "all-work"
  | "rename"
  | "duplicate"
  | "download"
  | "download-latex"
  | "download-markdown"
  | "print"
  | "values"
  | "graph"
  | "cheatsheet"
  | "theme"
  | "decimal"
  | "notation"
  | "diagram"
  | "image"
  | "backup"
  | "import"

const ACTIONS: {
  group: string
  items: { id: CommandAction; label: string; icon: typeof Plus; hint?: string; keywords?: string[] }[]
}[] = [
  {
    group: "Notebook",
    items: [
      { id: "new", label: "New notebook", icon: Plus },
      { id: "rename", label: "Rename this notebook", icon: Pencil, keywords: ["title", "name"] },
      { id: "duplicate", label: "Duplicate this notebook", icon: CopyPlus, keywords: ["copy", "clone"] },
      { id: "templates", label: "Start from a template", icon: LayoutGrid },
      { id: "diagram", label: "Insert a diagram (flowchart, pie, sequence…)", icon: Workflow },
      { id: "image", label: "Add an image or photo", icon: ImagePlus },
    ],
  },
  {
    group: "Share & export",
    items: [
      { id: "share", label: "Copy share link", icon: Link2 },
      { id: "copy", label: "Copy with answers", icon: Copy },
      { id: "copy-line-latex", label: "Copy current line as LaTeX", icon: Sigma, keywords: ["tex", "overleaf", "equation"] },
      { id: "copy-latex", label: "Copy notebook as LaTeX", icon: Sigma, keywords: ["tex", "overleaf", "document"] },
      { id: "download", label: "Download as text", icon: Download },
      { id: "download-latex", label: "Download as LaTeX (.tex)", icon: FileCode2, keywords: ["tex", "overleaf", "latex"] },
      { id: "download-markdown", label: "Download as Markdown (.md)", icon: FileText, keywords: ["md", "obsidian", "notion"] },
      { id: "print", label: "Print or save as PDF (with work)", icon: Printer, hint: "⌘P" },
      { id: "backup", label: "Back up all notebooks", icon: HardDriveDownload },
      { id: "import", label: "Import notebooks, LaTeX (.tex), text or CSV", icon: FolderInput, keywords: ["csv", "data", "table", "tex", "latex", "overleaf"] },
    ],
  },
  {
    group: "View",
    items: [
      { id: "values", label: "Show values", icon: Variable },
      { id: "graph", label: "Show graph", icon: LineChart },
      { id: "cheatsheet", label: "Find examples, cheatsheet and syntax help", icon: BookOpen },
      { id: "theme", label: "Switch theme: system / light / dark", icon: Moon },
      { id: "all-work", label: "Show or hide all steps", icon: ListTree, keywords: ["work", "expand", "collapse", "unfold"] },
      { id: "notation", label: "Switch math between notation and plain text (x² ↔ x^2)", icon: Sigma },
      { id: "decimal", label: "Switch decimal point / comma (3.5 ↔ 3,5)", icon: Hash },
    ],
  },
]

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  notebooks: Notebook[]
  onAction: (action: CommandAction) => void
  onOpenNotebook: (id: string) => void
}

export function CommandMenu({ open, onOpenChange, notebooks, onAction, onOpenNotebook }: Props) {
  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Commands" description="Search commands and notebooks">
      <CommandInput placeholder="Type a command or notebook name…" />
      <CommandList>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {ACTIONS.map((g) => (
          <CommandGroup key={g.group} heading={g.group}>
            {g.items.map(({ id, label, icon: Icon, hint, keywords }) => (
              <CommandItem key={id} keywords={keywords} onSelect={() => run(() => onAction(id))}>
                <Icon />
                {label}
                {hint && <CommandShortcut>{hint}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        {notebooks.length > 0 && (
          <CommandGroup heading="Open notebook">
            {notebooks.map((n) => (
              <CommandItem key={n.id} value={`notebook ${n.title} ${n.id}`} onSelect={() => run(() => onOpenNotebook(n.id))}>
                <FileText />
                {n.title}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  )
}
