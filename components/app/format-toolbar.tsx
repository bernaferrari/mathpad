"use client"

import type { ReactNode } from "react"
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Code,
  Italic,
  List,
  MessageSquareText,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { FormatAction } from "@/components/editor/format-extension"
import type { BlockType, LineFormat } from "@/lib/notebook/line-format"
import { cn } from "@/lib/utils"
import { IconButton } from "./icon-button"

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const mod = isMac ? "⌘" : "Ctrl+"
const alt = isMac ? "⌥" : "Alt+"
const shift = isMac ? "⇧" : "Shift+"

const BLOCKS: { block: BlockType; label: string; shortcut: string; preview: string }[] = [
  { block: "text", label: "Normal text", shortcut: `${mod}${alt}0`, preview: "text-[13.5px]" },
  {
    block: "title",
    label: "Title",
    shortcut: `${mod}${alt}1`,
    preview: "font-display text-[19px] font-semibold tracking-[-0.01em]",
  },
  {
    block: "heading",
    label: "Heading",
    shortcut: `${mod}${alt}2`,
    preview: "font-display text-[15.5px] font-semibold",
  },
  { block: "note", label: "Note", shortcut: `${mod}/`, preview: "text-[13.5px] text-muted-foreground" },
  { block: "bullet", label: "Bulleted list", shortcut: `${mod}${shift}8`, preview: "text-[13.5px]" },
]

/** The editor keeps focus and selection while the toolbar is clicked. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault()

function Toggle({
  label,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  shortcut?: string
  pressed: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <IconButton
      label={disabled ? `${label} — for text lines, not math` : label}
      shortcut={disabled ? undefined : shortcut}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onMouseDown={keepFocus}
      onClick={() => {
        if (!disabled) onClick()
      }}
      className={cn(
        "size-8 rounded-md text-muted-foreground hover:text-foreground",
        pressed && "bg-accent text-foreground",
        disabled && "opacity-40 hover:bg-transparent hover:text-muted-foreground",
      )}
    >
      {children}
    </IconButton>
  )
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px bg-border" />

/**
 * Google Docs–style formatting. Everything it does is plain text in the
 * notebook — `# Title`, `**bold**`, `-> centered <-` — so Source view, exports
 * and share links keep it, and math lines are never rewritten.
 */
export function FormatToolbar({
  format,
  onFormat,
  className,
}: {
  format: LineFormat | null
  onFormat: (action: FormatAction) => void
  className?: string
}) {
  const f =
    format ??
    ({
      block: "text",
      align: "left",
      marks: { bold: false, italic: false, code: false },
      canFormat: false,
      canAlign: false,
    } satisfies LineFormat)
  const current = BLOCKS.find((b) => b.block === f.block) ?? BLOCKS[0]
  const mark = (m: "bold" | "italic" | "code") => () => onFormat({ type: "mark", mark: m })
  const align = (a: "left" | "center" | "right") => () => onFormat({ type: "align", align: a })

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className={cn(
        "flex items-center gap-0.5 rounded-xl bg-popover/95 p-1 shadow-(--elevation-popover) backdrop-blur-sm",
        className,
      )}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              onMouseDown={keepFocus}
              aria-label={`Text style: ${current.label}`}
              className="press h-8 w-[8.5rem] justify-between gap-1 px-2.5 text-[13px] font-medium text-foreground"
            />
          }
        >
          {current.label}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60" finalFocus={false}>
          {BLOCKS.map((b) => (
            <DropdownMenuItem
              key={b.block}
              onClick={() => onFormat({ type: "block", block: b.block })}
              className="gap-2 py-1.5"
            >
              <Check className={cn("size-3.5", b.block !== f.block && "invisible")} aria-hidden />
              <span className={cn("flex-1", b.preview)}>{b.block === "bullet" ? "• Bulleted list" : b.label}</span>
              <DropdownMenuShortcut>{b.shortcut}</DropdownMenuShortcut>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Divider />
      <Toggle label="Bold" shortcut={`${mod}B`} pressed={f.marks.bold} disabled={!f.canFormat} onClick={mark("bold")}>
        <Bold className="size-4" strokeWidth={2.4} />
      </Toggle>
      <Toggle
        label="Italic"
        shortcut={`${mod}I`}
        pressed={f.marks.italic}
        disabled={!f.canFormat}
        onClick={mark("italic")}
      >
        <Italic className="size-4" />
      </Toggle>
      <Toggle label="Code" shortcut={`${mod}E`} pressed={f.marks.code} disabled={!f.canFormat} onClick={mark("code")}>
        <Code className="size-4" />
      </Toggle>

      <Divider />
      <Toggle
        label="Align left"
        shortcut={`${mod}${shift}L`}
        pressed={f.canAlign && f.align === "left"}
        disabled={!f.canAlign}
        onClick={align("left")}
      >
        <AlignLeft className="size-4" />
      </Toggle>
      <Toggle
        label="Center"
        shortcut={`${mod}${shift}E`}
        pressed={f.align === "center"}
        disabled={!f.canAlign}
        onClick={align("center")}
      >
        <AlignCenter className="size-4" />
      </Toggle>
      <Toggle
        label="Align right"
        shortcut={`${mod}${shift}R`}
        pressed={f.align === "right"}
        disabled={!f.canAlign}
        onClick={align("right")}
      >
        <AlignRight className="size-4" />
      </Toggle>

      <Divider />
      <Toggle
        label="Bulleted list"
        shortcut={`${mod}${shift}8`}
        pressed={f.block === "bullet"}
        onClick={() => onFormat({ type: "block", block: "bullet" })}
      >
        <List className="size-4" />
      </Toggle>
      <Toggle
        label="Note (not calculated)"
        shortcut={`${mod}/`}
        pressed={f.block === "note"}
        onClick={() => onFormat({ type: "block", block: "note" })}
      >
        <MessageSquareText className="size-4" />
      </Toggle>
    </div>
  )
}
