"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { formatDistanceToNowStrict } from "date-fns"
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  FolderMinus,
  FolderPlus,
  HardDriveDownload,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react"
import { ThemeToggle } from "@/components/landing/theme-toggle"
import type { Notebook } from "@/lib/notebook/storage"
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
import { getNumberStyle, type DecimalPreference } from "@/lib/notebook/locale"
import { IconButton } from "./icon-button"
import { Logo } from "./logo"

interface Props {
  notebooks: Notebook[]
  activeId: string | null
  onOpen: (id: string) => void
  onNew: () => void
  onClose?: () => void
  onDelete: (id: string) => void
  onMoveToFolder: (id: string, folder: string | undefined) => void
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
  onDelete,
  onMoveToFolder,
  onTemplates,
  decimalPref,
  onDecimalChange,
  backup,
}: Props) {
  const [query, setQuery] = useState("")
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [folderDraft, setFolderDraft] = useState<{ notebookId: string; value: string } | null>(null)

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

  const commitFolderDraft = () => {
    if (!folderDraft) return
    const trimmed = folderDraft.value.trim()
    if (trimmed) onMoveToFolder(folderDraft.notebookId, trimmed)
    setFolderDraft(null)
  }

  const renderItem = (n: Notebook) => {
    const isActive = n.id === activeId
    const otherFolders = allFolders.filter((f) => f !== n.folder)
    return (
      <li key={n.id} className="group relative">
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
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {Date.now() - Date.parse(n.updatedAt) < 60_000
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
          <DropdownMenuContent align="end" className="w-48">
            {otherFolders.map((folder) => (
              <DropdownMenuItem key={folder} onClick={() => onMoveToFolder(n.id, folder)}>
                <Folder className="size-4" />
                Move to {folder}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              onClick={() => setFolderDraft({ notebookId: n.id, value: n.folder ?? "" })}
            >
              <FolderPlus className="size-4" />
              {n.folder ? "Rename folder…" : "Move to folder…"}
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
          {onClose && (
            <IconButton label="Close notebooks" className="size-11" onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 px-3 pt-3">
        <div className="flex gap-1.5">
          <Button onClick={onNew} className="press h-9 flex-1 justify-start gap-2 px-3 text-[13.5px]">
            <Plus className="size-4" />
            New notebook
          </Button>
          <IconButton label="Templates" variant="outline" className="size-9 bg-paper/70 hover:bg-paper" onClick={onTemplates}>
            <LayoutGrid className="size-4" />
          </IconButton>
        </div>

        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notebooks"
            aria-label="Search notebooks"
            className="h-9 border-border/70 bg-background/65 pl-8 text-sm shadow-none focus-visible:bg-paper"
          />
        </label>

        {folderDraft && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              commitFolderDraft()
            }}
            className="rounded-lg bg-paper p-2 shadow-(--elevation-subtle)"
          >
            <label className="block text-[11px] font-medium text-muted-foreground" htmlFor="np-folder-input">
              Folder or subject name
            </label>
            <div className="mt-1.5 flex gap-1">
              <Input
                id="np-folder-input"
                autoFocus
                value={folderDraft.value}
                onChange={(e) => setFolderDraft({ ...folderDraft, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setFolderDraft(null)
                }}
                placeholder="e.g. Physics 101"
                className="h-8 text-xs"
              />
              <Button type="submit" size="sm" className="h-8 px-2.5 text-xs">
                Save
              </Button>
            </div>
          </form>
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
            const isClosed = Boolean(collapsed[folder])
            return (
              <div key={folder}>
                <button
                  type="button"
                  aria-expanded={!isClosed}
                  onClick={() => setCollapsed((c) => ({ ...c, [folder]: !c[folder] }))}
                  className="mb-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                >
                  {isClosed ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
                  <Folder className="size-3.5 shrink-0 opacity-75" />
                  <span className="min-w-0 flex-1 truncate">{folder}</span>
                  <span className="font-mono text-[10.5px] opacity-70 tabular-nums">{items.length}</span>
                </button>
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
              <Button variant="ghost" size="sm" className="press -ml-1.5 h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-1.5 text-left" />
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
                {backup.saveError ? "Changes not saved" : backup.saving ? "Saving…" : "Notebook backups"}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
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
              <FolderInput /> Import a backup, text or CSV files
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
              Notebooks and images are saved in this browser, with no cloud sync. Clearing site data removes them. Download a backup to keep a copy. Share links contain text; local photos stay here.
              {backup.safariWarning && " Safari can clear site data after 7 days without a visit: back up, or add MathPad to your Home Screen."}
            </p>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className="press h-7 shrink-0 bg-paper/70 px-2 font-mono text-xs text-muted-foreground hover:bg-paper hover:text-foreground"
                title="Decimal mark"
                aria-label={`${getNumberStyle().decimal === "," ? "3,5" : "3.5"} — decimal mark`}
              />
            }
          >
            {getNumberStyle().decimal === "," ? "3,5" : "3.5"}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Decimal mark</DropdownMenuLabel>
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
