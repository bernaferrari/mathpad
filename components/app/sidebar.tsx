"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { formatDistanceToNowStrict } from "date-fns"
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderInput,
  FolderMinus,
  FolderPlus,
  HardDriveDownload,
  LayoutGrid,
  MoreHorizontal,
  PanelLeftClose,
  Pin,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react"
import { ThemeToggle } from "@/components/landing/theme-toggle"
import { UNTITLED_NOTEBOOK, type Notebook } from "@/lib/notebook/storage"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { DecimalPreference } from "@/lib/notebook/locale"
import { IconButton } from "./icon-button"
import { Logo } from "./logo"

interface Props {
  notebooks: Notebook[]
  activeId: string | null
  onOpen: (id: string) => void
  onNew: () => void
  onClose?: () => void
  /** Docked beside the notebook (vs. floating over it). */
  pinned?: boolean
  onPinChange?: (pinned: boolean) => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => boolean | void
  onDuplicate: (id: string) => void
  onMoveToFolder: (id: string, folder: string | undefined) => void
  onRenameFolder: (from: string, to: string) => boolean
  onTemplates: () => void
  decimalPref: DecimalPreference
  onDecimalChange: (pref: DecimalPreference) => void
  backup: {
    saveError: string | null
    saving: boolean
    lastBackup: string | null
    needsBackup: boolean
    safariWarning: boolean
    onBackup: () => void
    onImport: () => void
  }
}

export function Sidebar({
  notebooks,
  activeId,
  onOpen,
  onNew,
  onClose,
  pinned = false,
  onPinChange,
  onDelete,
  onRename,
  onDuplicate,
  onMoveToFolder,
  onRenameFolder,
  onTemplates,
  decimalPref,
  onDecimalChange,
  backup,
}: Props) {
  const [query, setQuery] = useState("")
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  // One inline text field at a time, shown right where it was asked for.
  const [draft, setDraft] = useState<
    | { kind: "move"; notebookId: string; value: string }
    | { kind: "rename"; notebookId: string; value: string }
    | { kind: "folder"; folder: string; value: string }
    | null
  >(null)

  const allFolders = useMemo(() => {
    const set = new Set<string>()
    for (const n of notebooks) if (n.folder) set.add(n.folder)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [notebooks])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notebooks
    return notebooks.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.text.toLowerCase().includes(q) ||
        (n.folder?.toLowerCase().includes(q) ?? false),
    )
  }, [notebooks, query])

  const hasFolders = useMemo(() => shown.some((n) => Boolean(n.folder)), [shown])

  const grouped = useMemo(() => {
    if (!hasFolders) return null
    const map = new Map<string, Notebook[]>()
    const unfiled: Notebook[] = []
    for (const n of shown) {
      if (n.folder) {
        const list = map.get(n.folder) ?? []
        list.push(n)
        map.set(n.folder, list)
      } else {
        unfiled.push(n)
      }
    }
    const groups = [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
    return { groups, unfiled }
  }, [shown, hasFolders])

  const commitDraft = () => {
    if (!draft) return
    const value = draft.value.trim()
    if (value) {
      if (draft.kind === "move") onMoveToFolder(draft.notebookId, value)
      else if (draft.kind === "rename") {
        // A failed save keeps the input open — the typed name is the only copy.
        if (onRename(draft.notebookId, value) === false) return
      } else if (!onRenameFolder(draft.folder, value)) return
    }
    setDraft(null)
  }

  const draftField = (label: string, placeholder: string) =>
    draft && (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          commitDraft()
        }}
        className="my-1 rounded-lg bg-paper p-2 shadow-(--elevation-subtle)"
      >
        <label className="block text-[11px] font-medium text-muted-foreground" htmlFor="np-sidebar-draft">
          {label}
        </label>
        <div className="mt-1.5 flex gap-1">
          <Input
            id="np-sidebar-draft"
            autoFocus
            value={draft.value}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft({ ...draft, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") setDraft(null)
            }}
            placeholder={placeholder}
            className="h-8 text-base sm:text-xs"
          />
          <Button type="submit" size="sm" className="h-8 px-2.5 text-xs">
            Save
          </Button>
        </div>
      </form>
    )

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  const renderItem = (n: Notebook) => {
    const isActive = n.id === activeId
    const otherFolders = allFolders.filter((f) => f !== n.folder)
    const editing = draft && draft.kind !== "folder" && draft.notebookId === n.id
    return (
      <li key={n.id} className="group relative">
        {editing && draft.kind === "rename" ? (
          draftField("Notebook name", "e.g. Lab 3 — pendulum")
        ) : (
          <>
            <button
              onClick={() => onOpen(n.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "w-full rounded-lg px-2.5 py-2 pr-10 text-left transition-[background-color,box-shadow] duration-150",
                isActive
                  ? "bg-paper text-foreground shadow-(--elevation-item)"
                  : "text-foreground/85 hover:bg-accent/70 hover:text-foreground",
              )}
            >
              <span className="block truncate text-[13.5px] font-medium leading-snug" title={n.title}>
                {n.title}
              </span>
              <span
                className={cn("mt-0.5 block text-[11px] text-muted-foreground", notebooks.length === 1 && "sr-only")}
              >
                {now - Date.parse(n.updatedAt) < 60_000
                  ? "Just now"
                  : formatDistanceToNowStrict(new Date(n.updatedAt), { addSuffix: true })}
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`More actions for ${n.title}`}
                    className="absolute right-1 top-1/2 size-8 -translate-y-1/2 text-muted-foreground pointer-fine:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100"
                  />
                }
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={() =>
                    setDraft({ kind: "rename", notebookId: n.id, value: n.title === UNTITLED_NOTEBOOK ? "" : n.title })
                  }
                >
                  <Pencil className="size-4" />
                  Rename…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDuplicate(n.id)}>
                  <Copy className="size-4" />
                  Duplicate
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {otherFolders.map((folder) => (
                  <DropdownMenuItem key={folder} onClick={() => onMoveToFolder(n.id, folder)}>
                    <Folder className="size-4" />
                    Move to {folder}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onClick={() => setDraft({ kind: "move", notebookId: n.id, value: "" })}>
                  <FolderPlus className="size-4" />
                  Move to new folder…
                </DropdownMenuItem>
                {n.folder && (
                  <DropdownMenuItem onClick={() => onMoveToFolder(n.id, undefined)}>
                    <FolderMinus className="size-4" />
                    Remove from folder
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onDelete(n.id)}>
                  <Trash2 className="size-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        {editing && draft.kind === "move" && draftField("New folder or subject", "e.g. Physics 101")}
      </li>
    )
  }

  return (
    <nav className="flex h-full flex-col bg-card pb-[max(0.5rem,env(safe-area-inset-bottom))]" aria-label="Notebooks">
      <div className="flex h-14 shrink-0 items-center justify-between gap-1 border-b border-border/70 px-3.5">
        <Link href="/" aria-label="MathPad home" className="rounded-md">
          <Logo />
        </Link>
        <div className="flex items-center">
          <ThemeToggle />
          {onPinChange && (
            <IconButton
              label={pinned ? "Hide notebook list" : "Keep notebook list open"}
              shortcut={pinned ? "⌘/Ctrl \\" : undefined}
              className="size-9 text-muted-foreground hover:text-foreground"
              onClick={() => onPinChange(!pinned)}
            >
              {pinned ? <PanelLeftClose className="size-4" /> : <Pin className="size-4" />}
            </IconButton>
          )}
          {onClose && (
            <IconButton label="Close notebooks" className="size-11" onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 px-3 pt-3">
        <div className="flex gap-1.5">
          <Button
            onClick={onNew}
            variant={notebooks.length <= 1 ? "outline" : "default"}
            className="press h-9 flex-1 justify-start gap-2 px-3 text-[13.5px]"
          >
            <Plus className="size-4" />
            New notebook
          </Button>
          <IconButton
            label="Templates"
            variant="ghost"
            className="size-9 text-muted-foreground hover:text-foreground"
            onClick={onTemplates}
          >
            <LayoutGrid className="size-4" />
          </IconButton>
        </div>

        {(notebooks.length > 1 || query) && (
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search notebooks"
              aria-label="Search notebooks"
              data-notebook-search
              onKeyDown={(e) => {
                if (e.key === "Enter" && query.trim() && shown[0]) {
                  e.preventDefault()
                  onOpen(shown[0].id)
                }
              }}
              className="h-9 border-border/70 bg-background/65 pl-8 text-base shadow-none focus-visible:bg-paper sm:text-sm"
            />
          </label>
        )}
      </div>

      {!grouped ? (
        <ul aria-label="Notebook list" className="mt-2.5 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-2">
          {shown.map(renderItem)}
          {shown.length === 0 && (
            <li className="px-3 py-8 text-center text-xs text-muted-foreground">
              {query.trim() ? `No notebooks match “${query.trim()}”` : "No notebooks yet"}
            </li>
          )}
        </ul>
      ) : (
        <div className="mt-2.5 min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 pb-2">
          {grouped.groups.map(([folder, items]) => {
            const isClosed = Object.hasOwn(collapsed, folder) && Boolean(collapsed[folder])
            if (draft?.kind === "folder" && draft.folder === folder) {
              return <div key={folder}>{draftField(`Rename “${folder}”`, folder)}</div>
            }
            return (
              <div key={folder}>
                <div className="group/folder relative">
                  <button
                    type="button"
                    aria-expanded={!isClosed}
                    onClick={() => setCollapsed((c) => ({ ...c, [folder]: !(Object.hasOwn(c, folder) && c[folder]) }))}
                    className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                  >
                    {isClosed ? (
                      <ChevronRight className="size-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="size-3.5 shrink-0" />
                    )}
                    <Folder className="size-3.5 shrink-0 opacity-75" />
                    <span className="min-w-0 flex-1 truncate">{folder}</span>
                    <span className="font-mono text-[10.5px] opacity-70 tabular-nums group-hover/folder:opacity-0 group-focus-within/folder:opacity-0">
                      {items.length}
                    </span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Folder actions for ${folder}`}
                          className="absolute right-0.5 top-1/2 size-7 -translate-y-1/2 text-muted-foreground pointer-fine:opacity-0 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100 data-popup-open:opacity-100"
                        />
                      }
                    >
                      <MoreHorizontal className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onClick={() => setDraft({ kind: "folder", folder, value: folder })}>
                        <Pencil className="size-4" />
                        Rename folder…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => items.forEach((n) => onMoveToFolder(n.id, undefined))}>
                        <FolderMinus className="size-4" />
                        Ungroup notebooks
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {!isClosed && (
                  <ul aria-label={folder} className="space-y-0.5 pl-2">
                    {items.map(renderItem)}
                  </ul>
                )}
              </div>
            )
          })}
          {grouped.unfiled.length > 0 && (
            <div>
              <p className="mb-1 px-2 text-[11px] font-medium text-muted-foreground">Unfiled</p>
              <ul aria-label="Unfiled notebooks" className="space-y-0.5">
                {grouped.unfiled.map(renderItem)}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3 pt-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="press -ml-1.5 h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-1.5 text-left"
              />
            }
          >
            <span className="relative shrink-0">
              <ShieldCheck className={cn("size-4", backup.saveError ? "text-destructive" : "text-muted-foreground")} />
              {backup.needsBackup && (
                <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[color:var(--error-ink)]" />
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-foreground">
                {backup.saveError ? (
                  "Changes not saved"
                ) : backup.saving ? (
                  "Saving…"
                ) : (
                  <>
                    <span className="sr-only">Notebook backups</span>
                    <span aria-hidden>Backups</span>
                  </>
                )}
              </span>
              <span
                className={cn(
                  "block whitespace-normal text-[11px] leading-tight text-muted-foreground",
                  !backup.needsBackup && !backup.lastBackup && "sr-only",
                )}
              >
                {backup.lastBackup
                  ? `Backed up ${formatDistanceToNowStrict(new Date(backup.lastBackup), { addSuffix: true })}`
                  : "Not backed up yet"}
              </span>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-72">
            <DropdownMenuItem onClick={backup.onBackup}>
              <HardDriveDownload /> Back up all notebooks
            </DropdownMenuItem>
            <DropdownMenuItem onClick={backup.onImport}>
              <FolderInput /> Import a backup, LaTeX, text or CSV
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
              Notebooks and images are saved in this browser, with no cloud sync. Clearing site data removes them.
              Download a backup to keep a copy. Share links contain text; local photos stay here.
              {backup.safariWarning &&
                " Safari can clear site data after 7 days without a visit: back up, or add MathPad to your Home Screen."}
            </p>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="press h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                aria-label="Number format (decimal mark)"
              />
            }
          >
            Number format
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Number format</DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuRadioGroup
              value={decimalPref}
              onValueChange={(v) => {
                if (v === "auto" || v === "." || v === ",") onDecimalChange(v)
              }}
            >
              <DropdownMenuRadioItem value="auto">Automatic (from your language)</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value=".">Point · 3.5 · lists with ,</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value=",">Comma · 3,5 · lists with ;</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  )
}
