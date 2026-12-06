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
  PanelLeft,
  Pin,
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
  | "notebooks"
  | "pin-notebooks"

const ACTIONS: {
  group: string
  items: {
    id: CommandAction
    label: string
    icon: typeof Plus
    hint?: string
    keywords?: string[]
    renderedOnly?: boolean
  }[]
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
      {
        id: "copy-line-latex",
        label: "Copy current line as LaTeX",
        icon: Sigma,
        keywords: ["tex", "overleaf", "equation"],
      },
      { id: "copy-latex", label: "Copy notebook as LaTeX", icon: Sigma, keywords: ["tex", "overleaf", "document"] },
      { id: "download", label: "Download as text", icon: Download },
      {
        id: "download-latex",
        label: "Download as LaTeX (.tex)",
        icon: FileCode2,
        keywords: ["tex", "overleaf", "latex"],
      },
      {
        id: "download-markdown",
        label: "Download as Markdown (.md)",
        icon: FileText,
        keywords: ["md", "obsidian", "notion"],
      },
      { id: "print", label: "Print or save as PDF (with work)", icon: Printer, hint: "⌘P" },
      { id: "backup", label: "Back up all notebooks", icon: HardDriveDownload },
      {
        id: "import",
        label: "Import notebooks, LaTeX (.tex), text or CSV",
        icon: FolderInput,
        keywords: ["csv", "data", "table", "tex", "latex", "overleaf"],
      },
    ],
  },
  {
    group: "View",
    items: [
      {
        id: "notebooks",
        label: "Show or hide notebooks",
        icon: PanelLeft,
        hint: "⌘\\",
        keywords: ["sidebar", "files", "list", "navigation"],
      },
      {
        id: "pin-notebooks",
        label: "Pin or unpin the notebook list",
        icon: Pin,
        keywords: ["sidebar", "dock", "keep open"],
      },
      { id: "values", label: "Show values", icon: Variable },
      { id: "graph", label: "Show graph", icon: LineChart },
      { id: "cheatsheet", label: "Find examples, cheatsheet and syntax help", icon: BookOpen },
      {
        id: "theme",
        label: "Switch between light and dark mode",
        icon: Moon,
        keywords: ["theme", "night", "appearance"],
      },
      {
        id: "all-work",
        label: "Show or hide all steps",
        icon: ListTree,
        keywords: ["work", "expand", "collapse", "unfold"],
        renderedOnly: true,
      },
      {
        id: "notation",
        label: "switch-view",
        icon: Sigma,
        keywords: ["plain text", "markdown", "notation", "source", "rendered"],
      },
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
  viewMode?: "rendered" | "source"
}

export function CommandMenu({ open, onOpenChange, notebooks, onAction, onOpenNotebook, viewMode = "rendered" }: Props) {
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
            {g.items
              .filter((item) => !(item.renderedOnly && viewMode === "source"))
              .map(({ id, label, icon: Icon, hint, keywords }) => (
                <CommandItem key={id} keywords={keywords} onSelect={() => run(() => onAction(id))}>
                  <Icon />
                  {label === "switch-view"
                    ? viewMode === "source"
                      ? "Switch to Rendered view"
                      : "Switch to Source view"
                    : label}
                  {hint && <CommandShortcut>{hint}</CommandShortcut>}
                </CommandItem>
              ))}
          </CommandGroup>
        ))}
        {notebooks.length > 0 && (
          <CommandGroup heading="Open notebook">
            {notebooks.map((n) => (
              <CommandItem
                key={n.id}
                value={`notebook ${n.title} ${n.id}`}
                onSelect={() => run(() => onOpenNotebook(n.id))}
              >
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
