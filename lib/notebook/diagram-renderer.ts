type Pele = typeof import("pele/lazy")

export interface RenderedDiagram {
  svg?: string
  width?: number
  error?: string
  /** A missing chunk can recover after the connection returns. */
  retryable?: boolean
}

const FORBIDDEN_SVG_TAGS =
  "script, foreignObject, iframe, object, embed, meta, link, style, animate, animateMotion, animateTransform, set, handler, listener"
const FORBIDDEN_SVG_TAG_RE =
  /<(script|foreignObject|iframe|object|embed|meta|link|style|animate|animateMotion|animateTransform|set|handler|listener)\b[\s\S]*?(?:<\/\1\s*>|\/>)/gi
const FORBIDDEN_SVG_OPEN_RE =
  /<\/?(?:script|foreignObject|iframe|object|embed|meta|link|style|animate|animateMotion|animateTransform|set|handler|listener)\b[^>]*>/gi

function isSafeSvgHref(raw: string): boolean {
  // Strip ASCII control characters, whitespace, and null bytes before checking scheme.
  const normalized = raw.replace(/[\x00-\x20]+/g, "").toLowerCase()
  return normalized.startsWith("#")
}

function isDangerousCss(raw: string): boolean {
  const normalized = raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\[0-9a-f]{1,6}\s?/gi, "")
    .replace(/[\x00-\x20]+/g, "")
    .toLowerCase()
  return normalized.includes("url(") || normalized.includes("expression(") || normalized.includes("@import")
}

/** Defense-in-depth sanitizer for rendered SVG markup before innerHTML injection. */
export function sanitizeSvg(svg: string): string {
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
      // Never fall back to regex-only sanitization on malformed XML — reject it outright.
      if (doc.querySelector("parsererror")) return ""
      if (!doc.documentElement || doc.documentElement.localName.toLowerCase() !== "svg") return ""
      for (const el of doc.querySelectorAll(FORBIDDEN_SVG_TAGS)) el.remove()
      for (const el of doc.querySelectorAll("*")) {
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase()
          const local = (attr.localName || attr.name).toLowerCase()
          if (name.startsWith("on") || local.startsWith("on")) {
            el.removeAttribute(attr.name)
          } else if (local === "href" || name.endsWith(":href")) {
            if (!isSafeSvgHref(attr.value)) el.removeAttribute(attr.name)
          } else if (local === "style" && isDangerousCss(attr.value)) {
            el.removeAttribute(attr.name)
          }
        }
      }
      return new XMLSerializer().serializeToString(doc.documentElement)
    } catch {
      return ""
    }
  }
  // Non-DOM fallback (e.g. Node unit tests without DOMParser): strip forbidden tags,
  // event handlers (including slash-separated `<svg/onload=...>`), and all non-fragment hrefs.
  return svg
    .replace(FORBIDDEN_SVG_TAG_RE, "")
    .replace(FORBIDDEN_SVG_OPEN_RE, "")
    .replace(/(?:[\s/]+)on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)(?:[a-z0-9_-]+:)?href\s*=\s*(?:"(?!\s*#)[^"]*"|'(?!\s*#)[^']*'|(?![\s"']*#)[^\s>]+)/gi, "")
}

/** Share a successful lazy load, but allow a later render to retry a failed load. */
export class DiagramRenderer {
  private loading: Promise<Pele> | null = null
  private pele: Pele | null = null

  constructor(private load: () => Promise<Pele> = () => import("pele/lazy")) {}

  private library(): Promise<Pele> {
    this.loading ??= Promise.resolve()
      .then(() => this.load())
      .then((pele) => {
        this.pele = pele
        return pele
      })
      .catch((error) => {
        this.loading = null
        throw error
      })
    return this.loading
  }

  async render(source: string, maxWidth: number, fontFamily: string, idPrefix: string): Promise<RenderedDiagram> {
    let pele: Pele
    try {
      pele = await this.library()
    } catch {
      return {
        error: "Couldn't load diagrams. Check your connection and reopen this diagram to retry.",
        retryable: true,
      }
    }
    try {
      const result = await pele.renderAsync(source, {
        images: false,
        links: false,
        linkRel: "noopener noreferrer nofollow",
        maxWidth,
        fontFamily,
        idPrefix,
      })
      return { svg: sanitizeSvg(result.svg), width: result.width }
    } catch (error) {
      return { error: error instanceof pele.PeleError ? error.message : "This diagram couldn’t be drawn" }
    }
  }

  enableZoom(canvas: HTMLElement): { destroy: () => void } | undefined {
    return this.pele?.enableZoom(canvas) as { destroy: () => void } | undefined
  }
}
