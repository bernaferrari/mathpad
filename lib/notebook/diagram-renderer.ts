type Pele = typeof import("pele/lazy")

export interface RenderedDiagram {
  svg?: string
  width?: number
  error?: string
  /** A missing chunk can recover after the connection returns. */
  retryable?: boolean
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
      const result = await pele.renderAsync(source, {images: false, linkRel: "noopener nofollow", maxWidth, fontFamily, idPrefix})
      return {svg: result.svg, width: result.width}
    } catch (error) {
      return {error: error instanceof pele.PeleError ? error.message : "This diagram couldn’t be drawn"}
    }
  }

  enableZoom(canvas: HTMLElement) { this.pele?.enableZoom(canvas) }
}
