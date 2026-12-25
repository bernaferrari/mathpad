import { useRef } from "react"
import { Pencil } from "lucide-react"
import { UNTITLED_NOTEBOOK } from "@/lib/notebook/titles"
import { cn } from "@/lib/utils"

interface NotebookTitleProps {
  title?: string
  welcomeNotebook: boolean
  renaming: boolean
  saving: boolean
  saveError: string | null
  onStart: () => void
  onCancel: () => void
  onRename: (title: string) => void
}

export function NotebookTitle({
  title,
  welcomeNotebook,
  renaming,
  saving,
  saveError,
  onStart,
  onCancel,
  onRename,
}: NotebookTitleProps) {
  const cancelRename = useRef(false)
  return renaming && title !== undefined ? (
    <form
      className="min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault()
        onRename(new FormData(e.currentTarget).get("title")?.toString() ?? "")
      }}
    >
      <input
        name="title"
        aria-label="Notebook name"
        autoFocus
        defaultValue={title === UNTITLED_NOTEBOOK ? "" : title}
        placeholder="Name this notebook"
        onFocus={(e) => {
          // A fresh focus means a new editing gesture — a stale cancel
          // flag from an earlier Escape must not swallow this commit.
          cancelRename.current = false
          e.currentTarget.select()
        }}
        onBlur={(e) => {
          // Escape cancels: focusing the editor blurs this input first,
          // and a blur commit would save exactly what was cancelled.
          if (cancelRename.current) {
            cancelRename.current = false
            return
          }
          onRename(e.currentTarget.value)
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault()
            cancelRename.current = true
            onCancel()
          }
        }}
        className="-ml-1.5 h-8 w-full max-w-md rounded-md bg-paper px-1.5 text-base font-semibold tracking-[-0.01em] text-foreground shadow-(--elevation-subtle) outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-[15px]"
      />
    </form>
  ) : (
    <div className={cn("min-w-0 flex-1", welcomeNotebook && "md:flex md:items-center md:gap-3")}>
      <h1 className="min-w-0 truncate text-sm font-semibold tracking-[-0.01em] sm:text-[15px]">
        <button
          type="button"
          onClick={() => title !== undefined && onStart()}
          title="Rename notebook"
          className={cn(
            "-ml-1.5 inline-flex min-h-11 min-w-11 max-w-full items-center truncate rounded-md px-1.5 py-1 text-left font-semibold tracking-[-0.01em] transition-colors hover:bg-accent/70 sm:min-h-0 sm:min-w-0",
            title === UNTITLED_NOTEBOOK ? "text-muted-foreground" : "text-foreground",
          )}
        >
          <span data-notebook-title className={cn("truncate", welcomeNotebook && "md:sr-only")}>
            {title ?? "MathPad"}
          </span>
          <Pencil
            className={cn("hidden size-3 shrink-0 text-muted-foreground md:block", !welcomeNotebook && "ml-1.5")}
            aria-hidden
          />
          {welcomeNotebook && (
            <span aria-hidden className="ml-1.5 hidden text-xs font-medium text-muted-foreground md:inline">
              Rename
            </span>
          )}
        </button>
      </h1>
      {title !== undefined && (
        <p
          className={cn(
            "truncate text-[11px] leading-tight",
            !saveError && "hidden sm:block",
            saveError ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {saveError ? "Changes not saved" : saving ? "Saving…" : "Saved in this browser"}
        </p>
      )}
    </div>
  )
}
