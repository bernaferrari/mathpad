type Pele = typeof import("pele/lazy")

export interface RenderedDiagram {
  svg?: string
  width?: number
  error?: string
  /** A missing chunk can recover after the connection returns. */
  retryable?: boolean
}

const SVG_NS = "http://www.w3.org/2000/svg"
const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "use",
  "title",
  "desc",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "textpath",
  "marker",
  "clippath",
  "mask",
  "pattern",
  "lineargradient",
  "radialgradient",
  "stop",
  "filter",
  "fedropshadow",
  "fegaussianblur",
  "feoffset",
  "femerge",
  "femergenode",
  "feblend",
  "fecolormatrix",
  "fecomposite",
  "feflood",
  "femorphology",
  "switch",
])

const FORBIDDEN_SVG_TAG_RE =
  /<(script|foreignObject|iframe|object|embed|img|image|audio|video|source|meta|link|style|animate|animateColor|animateMotion|animateTransform|set|discard|handler|listener|a)\b[\s\S]*?(?:<\/\1\s*>|\/>)/gi
const FORBIDDEN_SVG_OPEN_RE =
  /<\/?(?:script|foreignObject|iframe|object|embed|img|image|audio|video|source|meta|link|style|animate|animateColor|animateMotion|animateTransform|set|discard|handler|listener|a)\b[^>]*>/gi

function isSafeSvgHref(raw: string): boolean {
  // Strip ASCII control characters, whitespace, and null bytes before checking fragment-only target.
  const normalized = raw.replace(/[\x00-\x20]+/g, "")
  return /^#[A-Za-z0-9_.:-]+$/.test(normalized)
}

function decodeCssEscapes(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-f]{1,6})[\t\n\f\r ]?/gi, (_, hex: string) => {
      const code = parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ""
    })
    .replace(/\\([\s\S])/g, "$1")
}

function hasExternalCssUrl(decoded: string): boolean {
  const re = /url\s*\(([^)]*)\)/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(decoded))) {
    const inner = match[1].trim().replace(/^['"]|['"]$/g, "")
    if (!isSafeSvgHref(inner)) return true
  }
  return false
}

function isDangerousCss(raw: string): boolean {
  const decoded = decodeCssEscapes(raw)
  const compact = decoded.replace(/[\x00-\x20]+/g, "").toLowerCase()
  if (
    compact.includes("expression(") ||
    compact.includes("@import") ||
    compact.includes("javascript:") ||
    compact.includes("vbscript:") ||
    compact.includes("behavior:") ||
    compact.includes("-moz-binding")
  )
    return true
  if (compact.includes("url(") && hasExternalCssUrl(decoded)) return true
  return false
}

function sanitizeDomSubtree(doc: Document, parent: Node) {
  for (const child of Array.from(parent.childNodes)) {
    // Convert CDATA sections to plain Text nodes so XMLSerializer escapes `<`, `>`, `&`
    // and prevents XML→HTML5 mXSS when inserted via innerHTML.
    if (child.nodeType === 4) {
      parent.replaceChild(doc.createTextNode(child.nodeValue ?? ""), child)
      continue
    }
    // Drop comments and processing instructions.
    if (child.nodeType === 7 || child.nodeType === 8) {
      parent.removeChild(child)
      continue
    }
    if (child.nodeType !== 1) continue
    const el = child as Element
    const local = (el.localName || el.tagName).toLowerCase()
    const ns = el.namespaceURI
    if (!ALLOWED_SVG_TAGS.has(local) || (ns !== null && ns !== SVG_NS)) {
      parent.removeChild(el)
      continue
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const attrLocal = (attr.localName || attr.name).toLowerCase()
      if (name.startsWith("on") || attrLocal.startsWith("on")) {
        el.removeAttribute(attr.name)
      } else if (attrLocal === "href" || name.endsWith(":href")) {
        if (!isSafeSvgHref(attr.value)) el.removeAttribute(attr.name)
      } else if (attrLocal === "style") {
        if (isDangerousCss(attr.value)) el.removeAttribute(attr.name)
      } else if (/url\s*\(/i.test(decodeCssEscapes(attr.value)) && hasExternalCssUrl(decodeCssEscapes(attr.value))) {
        el.removeAttribute(attr.name)
      }
    }
    sanitizeDomSubtree(doc, el)
  }
}

/** Defense-in-depth sanitizer for rendered SVG markup before innerHTML injection. */
export function sanitizeSvg(svg: string): string {
  // Reject DTD / entity declarations upfront to prevent XML entity tricks.
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(svg)) return ""
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
      // Never fall back to regex-only sanitization on malformed XML — reject it outright.
      if (doc.querySelector("parsererror")) return ""
      const root = doc.documentElement
      if (!root || root.localName.toLowerCase() !== "svg") return ""
      if (root.namespaceURI !== null && root.namespaceURI !== SVG_NS) return ""
      for (const attr of Array.from(root.attributes)) {
        const name = attr.name.toLowerCase()
        const attrLocal = (attr.localName || attr.name).toLowerCase()
        if (name.startsWith("on") || attrLocal.startsWith("on")) {
          root.removeAttribute(attr.name)
        } else if (attrLocal === "style" && isDangerousCss(attr.value)) {
          root.removeAttribute(attr.name)
        } else if (/url\s*\(/i.test(decodeCssEscapes(attr.value)) && hasExternalCssUrl(decodeCssEscapes(attr.value))) {
          root.removeAttribute(attr.name)
        }
      }
      sanitizeDomSubtree(doc, root)
      return new XMLSerializer().serializeToString(root)
    } catch {
      return ""
    }
  }
  // Non-DOM fallback (e.g. Node unit tests without DOMParser): strip CDATA sections,
  // forbidden tags, event handlers, dangerous styles, non-fragment hrefs, and external url().
  return svg
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
    .replace(FORBIDDEN_SVG_TAG_RE, "")
    .replace(FORBIDDEN_SVG_OPEN_RE, "")
    .replace(/(?:[\s/]+)on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)(?:[a-z0-9_-]+:)?href\s*=\s*(?:"(?!\s*#)[^"]*"|'(?!\s*#)[^']*'|(?![\s"']*#)[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (match, dq?: string, sq?: string) =>
      isDangerousCss(dq ?? sq ?? "") ? "" : match,
    )
    .replace(/(?:[\s/]+)[a-z0-9_-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (match, dq?: string, sq?: string) => {
      const val = decodeCssEscapes(dq ?? sq ?? "")
      return /url\s*\(/i.test(val) && hasExternalCssUrl(val) ? "" : match
    })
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
