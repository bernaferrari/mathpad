"use client"

import {
  BookOpen,
  Command,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  ImagePlus,
  LineChart,
  Link2,
  MoreHorizontal,
  PanelRight,
  Printer,
  Sigma,
  Variable,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  isFractionPreference,
  type FractionPreference,
  type NotebookViewMode,
} from "@/components/editor/notebook-view-mode"
import { cn } from "@/lib/utils"
import { IconButton } from "./icon-button"
import type { PanelTab } from "./side-panel"
import type { useNotebookExport } from "./use-notebook-export"

const PANEL_TABS: { id: PanelTab; label: string; icon: LucideIcon }[] = [
  { id: "values", label: "Values", icon: Variable },
  { id: "graph", label: "Graph", icon: LineChart },
  { id: "cheatsheet", label: "Examples", icon: BookOpen },
]

/** Keep the caret in the notebook when a header button is clicked with a mouse. */
export const keepEditorFocus = (e: React.MouseEvent) => {
  if (document.activeElement?.closest(".ProseMirror")) e.preventDefault()
}

interface NotebookToolbarProps {
  onAddImage: () => void
  viewMode: NotebookViewMode
  onChooseView: (mode: NotebookViewMode) => void
  fractionPreference: FractionPreference
  onFractionPreference: (value: FractionPreference) => void
  allWork: boolean
  onToggleAllWork: () => void
  onOpenCommands: () => void
  exports: Pick<
    ReturnType<typeof useNotebookExport>,
    "share" | "copyWithAnswers" | "copyLatex" | "download" | "downloadLatex" | "downloadMarkdown"
  > & { print: () => unknown }
  panel: {
    open: boolean
    tab: PanelTab
    /** The panel docks beside the notebook (wide screens) instead of covering it. */
    docked: boolean
    toggle: (tab: PanelTab) => void
    show: (tab: PanelTab) => void
    close: () => void
  }
  onBackup: () => void
}

/**
 * The notebook header's actions: image, view options, commands, share and
 * export, the side-panel tabs, and the phone overflow menu that holds the
 * same actions on small screens.
 */
export function NotebookToolbar({
  onAddImage,
  viewMode,
  onChooseView,
  fractionPreference,
  onFractionPreference,
  allWork,
  onToggleAllWork,
  onOpenCommands,
  exports,
  panel,
  onBackup,
}: NotebookToolbarProps) {
  const copyItems = (
    <>
      <DropdownMenuItem onClick={() => void exports.copyWithAnswers()}>
        <Copy /> Copy with answers
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void exports.copyLatex("notebook")}>
        <Sigma /> Copy notebook as LaTeX
      </DropdownMenuItem>
    </>
  )
  const exportDownloadItems = (
    <>
      <DropdownMenuItem onClick={() => void exports.download()}>
        <FileText /> Download as text
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void exports.downloadLatex()}>
        <FileCode2 /> Download as LaTeX (.tex)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void exports.downloadMarkdown()}>
        <FileText /> Download as Markdown (.md)
      </DropdownMenuItem>
    </>
  )
  const phoneDownloadItems = (
    <>
      <DropdownMenuItem onClick={() => void exports.download()}>
        <FileText /> Plain text (.txt)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void exports.downloadLatex()}>
        <FileCode2 /> LaTeX (.tex)
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void exports.downloadMarkdown()}>
        <FileText /> Markdown (.md)
      </DropdownMenuItem>
    </>
  )
  const printItem = (
    <DropdownMenuItem onClick={() => void exports.print()}>
      <Printer /> Print with work shown <DropdownMenuShortcut className="max-lg:hidden">Ctrl/⌘ P</DropdownMenuShortcut>
    </DropdownMenuItem>
  )
  const fractionOptions = (
    <DropdownMenuRadioGroup
      aria-label="Fractions"
      value={fractionPreference}
      onValueChange={(value) => {
        if (isFractionPreference(value)) onFractionPreference(value)
      }}
    >
      <DropdownMenuRadioItem value="auto" className="pointer-coarse:min-h-11">
        Automatic
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="inline" className="pointer-coarse:min-h-11">
        Inline
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="stacked" className="pointer-coarse:min-h-11">
        Stacked
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  )

  return (
    <div className="flex shrink-0 items-center justify-end gap-0.5 sm:gap-1">
      <IconButton
        label="Add an image or photo"
        className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
        onClick={onAddImage}
      >
        <ImagePlus className="size-4" />
      </IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton label="View" className="hidden text-muted-foreground hover:text-foreground lg:inline-flex" />
          }
        >
          <Eye className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Notebook view</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-label="Notebook view"
              value={viewMode}
              onValueChange={(value) => onChooseView(value as NotebookViewMode)}
            >
              <DropdownMenuRadioItem value="rendered" className="pointer-coarse:min-h-11">
                Rendered
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="source" className="pointer-coarse:min-h-11">
                Source
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            {viewMode === "rendered" && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Fractions</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>{fractionOptions}</DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {viewMode === "rendered" && (
              <DropdownMenuCheckboxItem checked={allWork} onCheckedChange={onToggleAllWork}>
                Show all steps
              </DropdownMenuCheckboxItem>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton
        label="Commands"
        className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
        shortcut="⌘/Ctrl K"
        onClick={onOpenCommands}
      >
        <Command className="size-4" />
      </IconButton>
      <span aria-hidden className="mx-1 hidden h-4 w-px bg-border/80 lg:block" />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              className="press hidden gap-1.5 text-muted-foreground hover:text-foreground lg:flex"
            />
          }
        >
          <Link2 className="size-4" /> Share &amp; export
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onClick={() => void exports.share()}>
            <Link2 /> Share a copy
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {copyItems}
          <DropdownMenuSeparator />
          {exportDownloadItems}
          <DropdownMenuSeparator />
          {printItem}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Panel tabs as toggles on wide screens; one button on small ones. */}
      <div
        role="group"
        aria-label="Side panel"
        className={cn(
          "ml-1 hidden items-center gap-0.5 rounded-lg bg-muted/70 p-0.5",
          !(panel.open && panel.docked) && "lg:flex",
        )}
      >
        {PANEL_TABS.map(({ id, label, icon: Icon }) => {
          const on = panel.open && panel.tab === id
          return (
            <Button
              key={id}
              variant="ghost"
              size="sm"
              aria-pressed={on}
              className={cn(
                "press gap-1.5 rounded-md px-2",
                on
                  ? "bg-paper text-foreground shadow-(--elevation-item)"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onMouseDown={keepEditorFocus}
              onClick={() => panel.toggle(id)}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </Button>
          )
        })}
      </div>
      <IconButton
        label={panel.open ? "Close side panel" : "Values, graph & examples"}
        className={cn(
          "size-11 hidden min-[380px]:inline-flex lg:hidden",
          !panel.open && "text-muted-foreground hover:text-foreground",
        )}
        aria-expanded={panel.open}
        variant={panel.open ? "secondary" : "ghost"}
        onClick={() => (panel.open ? panel.close() : panel.show(panel.tab))}
      >
        <PanelRight className="size-4" />
      </IconButton>
      <Button
        variant="ghost"
        aria-expanded={panel.open && panel.tab === "cheatsheet"}
        className="h-11 px-2 text-sm lg:hidden"
        onMouseDown={keepEditorFocus}
        onClick={() => panel.toggle("cheatsheet")}
      >
        Examples
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              label="More notebook actions"
              className="size-11 text-muted-foreground hover:text-foreground lg:hidden"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="np-phone-menu w-56" landmarkLabel="Notebook actions">
          <DropdownMenuItem onClick={() => void exports.share()}>
            <Link2 /> Share a copy
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onAddImage}>
            <ImagePlus /> Add an image or photo
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {copyItems}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download /> Download
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="np-phone-menu w-44" landmarkLabel="Download formats">
              {phoneDownloadItems}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {printItem}
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Eye /> Notebook view
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="np-phone-menu w-44" landmarkLabel="Notebook view options">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Notebook view</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  aria-label="Notebook view"
                  value={viewMode}
                  onValueChange={(value) => onChooseView(value as NotebookViewMode)}
                >
                  <DropdownMenuRadioItem value="rendered" className="pointer-coarse:min-h-11">
                    Rendered
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="source" className="pointer-coarse:min-h-11">
                    Source
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                {viewMode === "rendered" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Fractions</DropdownMenuLabel>
                    {fractionOptions}
                    <DropdownMenuSeparator />
                  </>
                )}
                {viewMode === "rendered" && (
                  <DropdownMenuCheckboxItem checked={allWork} onCheckedChange={onToggleAllWork}>
                    Show all steps
                  </DropdownMenuCheckboxItem>
                )}
              </DropdownMenuGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-[380px]:hidden" onClick={() => panel.show("values")}>
            <PanelRight /> Values, graph &amp; examples
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onBackup}>
            <Download /> Back up all notebooks
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onOpenCommands}>
            <Command /> All commands
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
