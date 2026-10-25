"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { formatDistanceToNowStrict } from "date-fns"
import { FolderInput, HardDriveDownload, LayoutGrid, Moon, MoreHorizontal, Plus, Search, ShieldCheck, Sun, Trash2 } from "lucide-react"
import { useTheme } from "next-themes"
import type { Notebook } from "@/lib/notebook/storage"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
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
  onDelete: (id: string) => void
  onTemplates: () => void
  decimalPref: DecimalPreference
  onDecimalChange: (pref: DecimalPreference) => void
  backup: {
    saveError: string | null
    lastBackup: string | null
    needsBackup: boolean
    safariWarning: boolean
    onBackup: () => void
    onImport: () => void
  }
}

export function Sidebar({ notebooks, activeId, onOpen, onNew, onDelete, onTemplates, decimalPref, onDecimalChange, backup }: Props) {
  const [query, setQuery] = useState("")
  const { resolvedTheme, setTheme } = useTheme()

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notebooks
    return notebooks.filter(
      (n) => n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q),
    )
  }, [notebooks, query])

  return (
    <nav className="flex h-full flex-col gap-3 p-3" aria-label="Notebooks">
      <div className="flex items-center justify-between px-1.5 pt-1">
        <Link href="/" aria-label="MathPad home" className="rounded-md">
          <Logo />
        </Link>
        <IconButton
          label={resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
          className="size-8"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </IconButton>
      </div>

      <div className="flex gap-2">
        <Button onClick={onNew} className="press flex-1 justify-start gap-2">
          <Plus className="size-4" />
          New notebook
        </Button>
        <IconButton label="Templates" variant="outline" onClick={onTemplates}>
          <LayoutGrid className="size-4" />
        </IconButton>
      </div>

      <label className="relative block">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search notebooks"
          aria-label="Search notebooks"
          className="pl-8"
        />
      </label>

      <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
        {shown.map((n) => (
          <li key={n.id} className="group relative">
            <button
              onClick={() => onOpen(n.id)}
              aria-current={n.id === activeId ? "page" : undefined}
              className={cn(
                "w-full rounded-lg px-2.5 py-2 pr-9 text-left transition-colors",
                "hover:bg-accent",
                n.id === activeId && "bg-accent",
              )}
            >
              <span className="block truncate text-sm font-medium">{n.title}</span>
              <span className="block text-xs text-muted-foreground">
                {formatDistanceToNowStrict(new Date(n.updatedAt), { addSuffix: true })}
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`More actions for ${n.title}`}
                  className="absolute right-1 top-1/2 size-7 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onClick={() => onDelete(n.id)}>
                  <Trash2 className="size-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-2.5 py-6 text-center text-sm text-muted-foreground">No notebooks match “{query}”</li>
        )}
      </ul>

      <div className="flex items-center justify-between gap-2 px-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="press -ml-2 h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-1.5 text-left">
              <span className="relative shrink-0">
                <ShieldCheck className={cn("size-4", backup.saveError ? "text-destructive" : "text-muted-foreground")} />
                {backup.needsBackup && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-[color:var(--error-ink)]" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium">{backup.saveError ? "Changes not saved" : "Saved on this device"}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {backup.lastBackup
                    ? `Backed up ${formatDistanceToNowStrict(new Date(backup.lastBackup), { addSuffix: true })}`
                    : "Not backed up yet"}
                </span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-72">
            <DropdownMenuItem onClick={backup.onBackup}>
              <HardDriveDownload /> Back up all notebooks
            </DropdownMenuItem>
            <DropdownMenuItem onClick={backup.onImport}>
              <FolderInput /> Import a backup or text files
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
              Notebooks and images stay on this device — nothing is uploaded unless you share a link.
              {backup.safariWarning && " Safari can clear site data after 7 days without a visit: back up, or add MathPad to your Home Screen."}
            </p>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="press h-7 shrink-0 px-2 font-mono text-xs"
              title="Decimal mark"
              aria-label={`${getNumberStyle().decimal === "," ? "3,5" : "3.5"} — decimal mark`}
            >
              {getNumberStyle().decimal === "," ? "3,5" : "3.5"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-56">
            <DropdownMenuLabel>Decimal mark</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={decimalPref} onValueChange={(v) => onDecimalChange(v as DecimalPreference)}>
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
