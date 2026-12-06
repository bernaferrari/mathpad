import { toast } from "sonner"
import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { allowedImageHosts, acquireImageURL, saveImageFiles } from "@/lib/notebook/images"
import { ImageSafetyError } from "@/lib/notebook/image-validation"
import { parseImageLine, type ImageLine } from "@/lib/notebook/lines"
import { notebookView } from "./notebook-view-mode"

/*
 * Images are Markdown lines: `![caption](local:<id>)` or `![caption](https://…)`.
 * Like diagrams, the picture replaces its line until the caret is on it.
 *
 * Privacy: images stored on this device show right away. Images from the web
 * load only after the student clicks — otherwise a shared notebook could
 * track whoever opens it.
 */

type Anchors = Map<symbol, number | null>
type ImageMeta = { anchor: { id: symbol; pos: number } } | { forget: symbol } | { refresh: true }
interface ImagePluginState {
  anchors: Anchors
  decorations: DecorationSet
  mode: "rendered" | "source"
}

export const imagePluginKey = new PluginKey<ImagePluginState>("mathpad-image")
const refreshMeta = { refresh: true }
const cleanups = new WeakMap<Node, () => void>()

function lineIndexAt(view: EditorView, el: HTMLElement): number {
  const pos = Math.min(view.posAtDOM(el, 0), view.state.doc.content.size)
  return view.state.doc.resolve(pos).index(0)
}

function revealLine(view: EditorView, lineIndex: number) {
  let end: number | null = null
  view.state.doc.forEach((node, offset, index) => {
    if (index === lineIndex) end = offset + 1 + node.content.size
  })
  if (end === null) return
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)))
  view.focus()
}

function figureEl(view: EditorView, image: ImageLine, editing: boolean) {
  const figure = document.createElement("figure")
  figure.className = editing ? "np-image np-image-preview" : "np-image"
  figure.contentEditable = "false"

  const frame = document.createElement("div")
  frame.className = "np-image-frame"
  figure.appendChild(frame)

  if (image.alt) {
    const caption = document.createElement("figcaption")
    caption.textContent = image.alt // text only
    figure.appendChild(caption)
  }

  const showImage = (src: string) => {
    const img = document.createElement("img")
    img.alt = image.alt
    img.decoding = "async"
    img.loading = "lazy"
    img.referrerPolicy = "no-referrer"
    img.src = src
    img.onerror = () => {
      frame.textContent = "This image couldn’t be loaded"
      frame.classList.add("np-image-missing")
    }
    frame.replaceChildren(img)
  }

  if (image.kind === "local") {
    let active = true
    const lease = acquireImageURL(image.src.slice("local:".length))
    cleanups.set(figure, () => {
      active = false
      lease.release()
    })
    frame.classList.add("np-image-loading")
    void lease.url
      .then((url) => {
        if (!active) return
        frame.classList.remove("np-image-loading")
        if (url) showImage(url)
        else {
          frame.textContent =
            "This image isn’t on this device (images stay where they were added — restore a backup to bring them back)"
          frame.classList.add("np-image-missing")
        }
      })
      .catch((error) => {
        if (!active) return
        frame.classList.remove("np-image-loading")
        frame.classList.add("np-image-missing")
        frame.textContent =
          error instanceof ImageSafetyError
            ? `${error.message} Its original bytes are still kept in backups.`
            : error instanceof Error
              ? error.message
              : "Image storage couldn't be opened. Allow storage for this site and retry."
      })
  } else if (image.kind === "missing") {
    frame.textContent =
      "This photo wasn't included. Restore its original notebook from backup, or edit this image source to reconnect it."
    frame.classList.add("np-image-missing")
  } else {
    const url = new URL(image.src)
    const origin = url.origin
    if (allowedImageHosts.has(origin)) showImage(image.src)
    else {
      const button = document.createElement("button")
      button.type = "button"
      button.className = "np-image-load"
      button.textContent = `Load image from ${url.host}`
      button.title = "Images from the web load only when you ask — the site will see your visit"
      button.addEventListener("mousedown", (e) => e.preventDefault())
      button.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          e.stopPropagation()
          button.click()
        }
      })
      button.addEventListener("click", (e) => {
        e.stopPropagation()
        allowedImageHosts.add(origin)
        view.dispatch(view.state.tr.setMeta(imagePluginKey, refreshMeta))
      })
      frame.appendChild(button)
      frame.classList.add("np-image-remote")
    }
  }

  if (!editing) {
    // Keep the edit action separate from the remote-image button: nested
    // interactive roles hide the load action from some screen readers.
    const edit = document.createElement("button")
    edit.type = "button"
    edit.className = "np-image-edit"
    edit.textContent = `Edit ${image.alt || "image"} source`
    edit.addEventListener("mousedown", (e) => e.preventDefault())
    edit.addEventListener("click", (e) => {
      e.stopPropagation()
      revealLine(view, lineIndexAt(view, figure))
    })
    edit.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        e.stopPropagation()
        edit.click()
      }
    })
    figure.appendChild(edit)
    figure.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return
      e.preventDefault()
    })
    figure.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button")) return
      revealLine(view, lineIndexAt(view, figure))
    })
  }
  return figure
}

function build(state: EditorState): DecorationSet {
  // Source mode shows the literal `![caption](src)` line; file insertion and
  // anchor tracking are plugin state, not decorations, and stay fully alive.
  if (notebookView(state) === "source") return DecorationSet.empty
  const decorations: Decoration[] = []
  const caret = state.selection.from
  state.doc.forEach((node, pos) => {
    const image = parseImageLine(node.textContent)
    if (!image) return
    const end = pos + node.nodeSize
    const editing = caret > pos && caret < end
    const key = `img:${editing ? "edit" : "view"}:${image.src}:${image.alt}:${image.kind === "remote" && allowedImageHosts.has(new URL(image.src).origin)}`
    decorations.push(Decoration.node(pos, end, { class: editing ? "np-image-source" : "np-image-hidden" }))
    decorations.push(
      editing
        ? Decoration.widget(end, (v) => figureEl(v, image, true), {
            side: -1,
            key,
            ignoreSelection: true,
            destroy: (node) => cleanups.get(node)?.(),
          })
        : Decoration.widget(pos, (v) => figureEl(v, image, false), {
            side: -1,
            key,
            ignoreSelection: true,
            destroy: (node) => cleanups.get(node)?.(),
          }),
    )
  })
  return DecorationSet.create(state.doc, decorations)
}

export interface ImageInsertion {
  insert: (files: File[]) => Promise<boolean>
  cancel: () => void
}

/** Track the original paragraph through edits while a picker or image decoding is pending. */
export function prepareImageInsertion(view: EditorView, atPos?: number): ImageInsertion {
  const id = Symbol("image insertion")
  const doc = view.state.doc
  const position = Math.max(0, Math.min(atPos ?? view.state.selection.from, doc.content.size))
  let $pos = doc.resolve(position)
  if ($pos.depth === 0) {
    const inside = $pos.nodeAfter ? position + 1 : position - 1
    $pos = doc.resolve(Math.max(1, Math.min(inside, doc.content.size - 1)))
  }
  // Track the paragraph boundary, not its first character: deleting that
  // character must not be mistaken for deleting the whole paragraph.
  view.dispatch(view.state.tr.setMeta(imagePluginKey, { anchor: { id, pos: $pos.before(1) } } satisfies ImageMeta))
  let pending = true
  const cancel = () => {
    if (!pending) return
    pending = false
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(imagePluginKey, { forget: id } satisfies ImageMeta))
  }
  return {
    cancel,
    async insert(files) {
      if (!pending) return false
      if (view.isDestroyed) {
        cancel()
        return false
      }
      const images = files.filter((f) => f.type.startsWith("image/"))
      if (!images.length) {
        cancel()
        return false
      }
      const lines: string[] = []
      try {
        const imageIds = await saveImageFiles(
          images,
          () => pending && !view.isDestroyed && imagePluginKey.getState(view.state)?.anchors.get(id) != null,
        )
        if (!pending || view.isDestroyed) return false
        for (const [index, file] of images.entries()) {
          const caption = file.name ? file.name.replace(/\.[^.]+$/, "").replace(/[[\]()]/g, "") : "image"
          lines.push(`![${caption}](local:${imageIds[index]})`)
        }
        const state = view.state
        const anchor = imagePluginKey.getState(state)?.anchors.get(id)
        if (anchor == null)
          throw new Error("The insertion line was removed. Choose the image again at the new location.")
        const resolved = state.doc.resolve(anchor)
        const paragraph = resolved.depth === 0 ? resolved.nodeAfter : null
        if (!paragraph || paragraph.type !== state.schema.nodes.paragraph)
          throw new Error("The insertion line was removed. Choose the image again at the new location.")
        const nodes = lines.map((line) => state.schema.nodes.paragraph.create(null, state.schema.text(line)))
        view.dispatch(state.tr.insert(anchor + paragraph.nodeSize, nodes))
        return view.state.doc !== state.doc
      } catch (error) {
        if (!pending || view.isDestroyed) return false
        toast.error("Couldn't add the image", {
          description: error instanceof Error ? error.message : "Allow browser storage and retry.",
        })
        return false
      } finally {
        cancel()
      }
    },
  }
}

/** Save images after the original line even when the user moves the caret. */
export function insertImageFiles(view: EditorView, files: File[], atPos?: number) {
  return prepareImageInsertion(view, atPos).insert(files)
}

export const ImageExtension = Extension.create<{ onImportFiles?: (files: File[]) => Promise<void> | undefined }>({
  name: "mathpad-image",

  addProseMirrorPlugins() {
    const { onImportFiles } = this.options
    return [
      new Plugin<ImagePluginState>({
        key: imagePluginKey,
        state: {
          init: (_config, state) => ({
            anchors: new Map(),
            decorations: build(state),
            mode: notebookView(state),
          }),
          apply(tr, previous, _oldState, newState) {
            const meta = tr.getMeta(imagePluginKey) as ImageMeta | undefined
            const mode = notebookView(newState)
            const modeChanged = mode !== previous.mode
            const refresh = Boolean(meta && "refresh" in meta)
            let anchors = previous.anchors
            if (tr.docChanged || (meta && ("anchor" in meta || "forget" in meta))) {
              anchors = new Map(previous.anchors)
              if (tr.docChanged)
                for (const [id, pos] of anchors) {
                  if (pos === null) continue
                  const mapped = tr.mapping.mapResult(pos, 1)
                  anchors.set(id, mapped.deleted ? null : mapped.pos)
                }
              if (meta && "anchor" in meta) anchors.set(meta.anchor.id, meta.anchor.pos)
              if (meta && "forget" in meta) anchors.delete(meta.forget)
            }
            if (!tr.docChanged && !tr.selectionSet && !modeChanged && !refresh) {
              return anchors === previous.anchors ? previous : { ...previous, anchors }
            }
            return { anchors, decorations: build(newState), mode }
          },
        },
        props: {
          decorations(state) {
            return imagePluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
          handlePaste(view, event) {
            const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"))
            if (files.length === 0) return false
            event.preventDefault()
            void insertImageFiles(view, files)
            return true
          },
          handleDrop(view, event) {
            const files = Array.from(event.dataTransfer?.files ?? [])
            const pictures = files.filter((file) => file.type.startsWith("image/"))
            if (!pictures.length) return false // text-only drops are handled by the app
            event.preventDefault()
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
            const others = files.filter((file) => !file.type.startsWith("image/"))
            void insertImageFiles(view, pictures, at).then(() => {
              if (others.length) return onImportFiles?.(others)
            })
            return true
          },
        },
      }),
    ]
  },
})
