type Pele = typeof import("pele/lazy")

export interface RenderedDiagram {
  svg?: string
  width?: number
  error?: string
  /** A missing chunk can recover after the connection returns. */
  retryable?: boolean
}

/** Defense-in-depth sanitizer for rendered SVG markup before innerHTML injection. */
export function sanitizeSvg(svg: string): string {
  // Strip dangerous elements and event handlers even if the diagram library changes.
  let clean = svg
    .replace(/<(script|foreignObject|iframe|object|embed|meta|link)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|foreignObject|iframe|object|embed|meta|link)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*')/gi, "")
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(clean, "image/svg+xml")
      if (!doc.querySelector("parsererror")) {
        const forbidden = doc.querySelectorAll("script, foreignObject, iframe, object, embed, meta, link")
        for (const el of forbidden) el.remove()
        for (const el of doc.querySelectorAll("*")) {
          for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase()
            const val = attr.value.trim().toLowerCase()
            if (name.startsWith("on")) el.removeAttribute(attr.name)
            else if ((name === "href" || name === "xlink:href") && (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html") || val.startsWith("http:") || val.startsWith("https:") || val.startsWith("//"))) {
              el.removeAttribute(attr.name)
            }
          }
        }
        clean = new XMLSerializer().serializeToString(doc.documentElement)
      }
    } catch { /* fall back to regex-sanitized markup */ }
  }
  return clean
}

/** Share a successful lazy load, but allow a later render to retry a failed load. */
export class DiagramRenderer {
  private loading: Promise<Pele> | null = null
  private pele: Pele | null = null

  constructor(private load: () => Promise<Pele> = () => import("pele/lazy")) {}

  private library(): Promise<Pele> {
    this.loading ??= Promise.resolve().then(() => this.load()).then(pele => {
      this.pele = pele
      return pele
    }).catch(error => {
      this.loading = null
      throw error
    })
    return this.loading
  }

  async render(source: string, maxWidth: number, fontFamily: string, idPrefix: string): Promise<RenderedDiagram> {
    let pele: Pele
    try { pele = await this.library() }
    catch { return {error: "Couldn't load diagrams. Check your connection and reopen this diagram to retry.", retryable: true} }
    try {
      const result = await pele.renderAsync(source, {images: false, links: false, linkRel: "noopener noreferrer nofollow", maxWidth, fontFamily, idPrefix})
      return {svg: sanitizeSvg(result.svg), width: result.width}
    } catch (error) {
      return {error: error instanceof pele.PeleError ? error.message : "This diagram couldn’t be drawn"}
    }
  }

  enableZoom(canvas: HTMLElement): { destroy: () => void } | undefined {
    return this.pele?.enableZoom(canvas) as { destroy: () => void } | undefined
  }
}
