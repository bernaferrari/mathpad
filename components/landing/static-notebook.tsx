import { cn } from "@/lib/utils"
import { renderPreview, type StaticSource } from "./demo-preview"

/**
 * A read-only notebook for the landing page, rendered on the server with the
 * editor's own typesetting and styles, so what you see here is what the app shows.
 */
export function StaticNotebook({ className, ...notebook }: StaticSource & { className?: string }) {
  return (
    <div className={cn("np-sheet rounded-xl px-5 py-3.5 shadow-(--elevation-paper) sm:px-6", className)}>
      <div className="np-editor">
        <div className="np-paper np-compact np-static-paper">
          {renderPreview(notebook, ".").map((line, i) => (
            <p key={i} className={line.className} dangerouslySetInnerHTML={{ __html: line.html }} />
          ))}
        </div>
      </div>
    </div>
  )
}
