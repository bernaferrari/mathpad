import { useEffect, type RefObject } from "react"
import type { NotebookEditorHandle } from "@/components/editor/notebook-editor"
import { convertSource, getNumberStyle, localizeSource } from "@/lib/notebook/locale"

interface BrowserTools {
  registerTool(
    tool: {
      name: string
      description: string
      inputSchema: Record<string, unknown>
      execute: (args: { source?: string }, context: { signal?: AbortSignal }) => Promise<Record<string, unknown>>
    },
    options: { signal: AbortSignal },
  ): Promise<void>
}

// Each call needs a fresh decision. No notebook content is included in tool discovery.
export function useBrowserTools(editor: RefObject<NotebookEditorHandle | null>, readyId: string | null) {
  useEffect(() => {
    const tools = (document as Document & { modelContext?: BrowserTools }).modelContext
    if (!readyId || !tools?.registerTool) return
    const controller = new AbortController()
    const { signal } = controller
    const current = editor.current
    if (!current) return
    const available = (request?: AbortSignal) => !signal.aborted && !request?.aborted && editor.current === current
    const denied = { error: "Request declined or notebook changed" }
    async function register() {
      await tools!.registerTool(
        {
          name: "read_mathpad",
          description: "Read all source text of the current MathPad notebook with user approval. Decimal point syntax.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
          async execute(_args, { signal: request } = {}) {
            if (
              !available(request) ||
              !window.confirm(
                "Allow the browser assistant to read all text in this notebook, including private notes?",
              ) ||
              !available(request)
            )
              return denied
            return { source: convertSource(current!.getText(), getNumberStyle().decimal, ".") }
          },
        },
        { signal },
      )
      if (signal.aborted) return
      await tools!.registerTool(
        {
          name: "insert_mathpad",
          description:
            "Insert plain MathPad lines after the current line or into a blank line with user approval. Use decimal points and => for answers.",
          inputSchema: {
            type: "object",
            properties: { source: { type: "string", minLength: 1, maxLength: 500 } },
            required: ["source"],
            additionalProperties: false,
          },
          async execute({ source }, { signal: request } = {}) {
            if (
              typeof source !== "string" ||
              !source.trim() ||
              source.length > 500 ||
              source.split(/\r\n?|\n/).length > 12
            )
              return { error: "Send 1–12 lines up to 500 characters." }
            const text = localizeSource(source.replace(/\r\n?/g, "\n"))
            if (
              !available(request) ||
              !window.confirm("Insert these lines from the browser assistant at the current line?\n\n" + text) ||
              !available(request)
            )
              return denied
            current!.insertLines(text)
            return { inserted: true }
          },
        },
        { signal },
      )
    }
    register().catch(() => controller.abort())
    return () => controller.abort()
  }, [editor, readyId])
}
