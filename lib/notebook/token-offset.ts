/**
 * One drawn glyph carrying a multi-character source spelling — a Greek letter
 * like θ for `theta`. No position inside the spelling can ever be drawn, so
 * clicks and arrow keys treat it as one hop.
 */
export function isCompactGlyph(el: Element, from: number, to: number) {
  return (el.localName === "mi" || el.localName === "mo") && (el.textContent ?? "").length === 1 && to - from > 1
}

/** Pointer ratio to source offset: a compact glyph snaps to its nearer edge. */
export function tokenOffset(el: Element, from: number, to: number, ratio: number) {
  return isCompactGlyph(el, from, to) ? (ratio < 0.5 ? from : to) : Math.round(from + ratio * (to - from))
}
