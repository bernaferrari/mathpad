import { toast } from "sonner"
import { Extension } from "@tiptap/core"
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view"
import { allowedImageHosts, acquireImageURL, saveImageFile } from "@/lib/notebook/images"
import { parseImageLine, type ImageLine } from "@/lib/notebook/lines"

/*
 * Images are Markdown lines: `![caption](local:<id>)` or `![caption](https://…)`.
 * Like diagrams, the picture replaces its line until the caret is on it.
 *
 * Privacy: images stored on this device show right away. Images from the web
 * load only after the student clicks — otherwise a shared notebook could
 * track whoever opens it.
 */

export const imagePluginKey = new PluginKey("mathpad-image")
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
    cleanups.set(figure, () => { active = false; lease.release() })
    frame.classList.add("np-image-loading")
    void lease.url.then((url) => {
      if (!active) return
      frame.classList.remove("np-image-loading")
      if (url) showImage(url)
      else {
        frame.textContent = "This image isn’t on this device (images stay where they were added — restore a backup to bring them back)"
        frame.classList.add("np-image-missing")
      }
    }).catch(() => {
      if (!active) return
      frame.classList.remove("np-image-loading")
      frame.classList.add("np-image-missing")
      frame.textContent = "Image storage couldn't be opened. Allow storage for this site and retry."
    })
  } else {
    const host = new URL(image.src).host
    if (allowedImageHosts.has(host)) showImage(image.src)
    else {
      const button = document.createElement("button")
      button.type = "button"
      button.className = "np-image-load"
      button.textContent = `Load image from ${host}`
      button.title = "Images from the web load only when you ask — the site will see your visit"
      button.addEventListener("mousedown", (e) => e.preventDefault())
      button.addEventListener("click", (e) => {
        e.stopPropagation()
        allowedImageHosts.add(host)
        view.dispatch(view.state.tr.setMeta(imagePluginKey, refreshMeta))
      })
      frame.appendChild(button)
      frame.classList.add("np-image-remote")
    }
  }

  if (!editing) {
    figure.tabIndex = 0
    figure.setAttribute("role", "button")
    figure.setAttribute("aria-label", `${image.alt || "Image"} — press Enter to edit`)
    figure.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return
      e.preventDefault()
    })
    figure.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button")) return
      revealLine(view, lineIndexAt(view, figure))
    })
    figure.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault()
        revealLine(view, lineIndexAt(view, figure))
      }
    })
  }
  return figure
}

function build(state: EditorState): DecorationSet {
  const decorations: Decoration[] = []
  const caret = state.selection.from
  state.doc.forEach((node, pos) => {
    const image = parseImageLine(node.textContent)
    if (!image) return
    const end = pos + node.nodeSize
    const editing = caret > pos && caret < end
    const key = `img:${editing ? "edit" : "view"}:${image.src}:${image.alt}:${image.kind === "remote" && allowedImageHosts.has(new URL(image.src).host)}`
    decorations.push(Decoration.node(pos, end, { class: editing ? "np-image-source" : "np-image-hidden" }))
    decorations.push(
      editing
        ? Decoration.widget(end, (v) => figureEl(v, image, true), { side: -1, key, ignoreSelection: true, destroy: node => cleanups.get(node)?.() })
        : Decoration.widget(pos, (v) => figureEl(v, image, false), { side: -1, key, ignoreSelection: true, destroy: node => cleanups.get(node)?.() }),
    )
  })
  return DecorationSet.create(state.doc, decorations)
}

/** Save image files and add a line for each after the caret's line (or at `atPos`). */
export async function insertImageFiles(view: EditorView, files: File[], atPos?: number) {
  const images = files.filter((f) => f.type.startsWith("image/"))
  if (images.length === 0) return false
  const lines: string[] = []
  try {
    for (const file of images) {
      const id = await saveImageFile(file)
      const caption = file.name ? file.name.replace(/\.[^.]+$/, "").replace(/[[\]()]/g, "") : "image"
      lines.push(`![${caption}](local:${id})`)
    }
    if (view.isDestroyed) return false
    const { state } = view
    const $pos = state.doc.resolve(Math.min(atPos ?? state.selection.from, state.doc.content.size))
    const after = $pos.depth >= 1 ? $pos.after(1) : state.doc.content.size
    const paragraph = state.schema.nodes.paragraph
    const nodes = lines.map((l) => paragraph.create(null, state.schema.text(l)))
    view.dispatch(state.tr.insert(after, nodes))
    return true
  } catch (error) {
    toast.error("Couldn't add the image", { description: error instanceof Error ? error.message : "Allow browser storage and retry." })
    return false
  }
}

export const ImageExtension = Extension.create({
  name: "mathpad-image",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: imagePluginKey,
        props: {
          decorations: build,
          handlePaste(view, event) {
            const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"))
            if (files.length === 0) return false
            event.preventDefault()
            void insertImageFiles(view, files)
            return true
          },
          handleDrop(view, event) {
            const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"))
            if (files.length === 0) return false // notebooks/text files: the app imports them
            event.preventDefault()
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
            void insertImageFiles(view, files, at)
            return true
          },
        },
      }),
    ]
  },
})
