"use client"

/**
 * In-place typeset editing: the line being edited projects its typeset form
 * (fractions, radicals, powers) while the real ProseMirror source — the one
 * and only authority — stays underneath, visually collapsed but focusable and
 * typeable. Typing therefore needs no interception at all: the document
 * changes, the projection is rebuilt, and the drawn caret inside it follows
 * the real caret. Nothing here ever writes back to the document, and no
 * placeholder text enters the source, undo history, clipboard, export, or
 * the accessibility tree (the projection is aria-hidden).
 *
 * The first rule of the projection is that it never lies: a caret or
 * selection it cannot draw faithfully means no projection at all — the line
 * falls back to plain source editing, where the native caret is honest.
 */
import type { TypesetLine } from "@/lib/notebook/mathml"
import { isCompactGlyph, tokenOffset } from "@/lib/notebook/token-offset"

export type RenderLine = (source: string) => TypesetLine | null

/** Parses as a plain identifier, collides with nothing a student types. */
const SENTINEL = "qqnpqq"

const MAX_LINE = 4096

/** Structures that light up as one object while the caret is inside them. */
const STRUCTURE_FOCUS = "msqrt, mroot, mfrac, msup, msubsup, munderover, mrow.np-series, mtable"

/** Structures whose normalized range covers the whole written call — selectable as one object. */
const CALL_STRUCTURE = "msqrt,mroot,mrow.np-series"

/** A paintable token leaf: nothing mapped inside it, and never a call structure itself. */
export const isMappedLeaf = (el: Element, selector: string) =>
  !el.matches(CALL_STRUCTURE) && !el.querySelector(selector)
const isSlotLeaf = (el: Element) => isMappedLeaf(el, "[data-slot-from]")

const MATH_NS = "http://www.w3.org/1998/Math/MathML"

export interface ActiveProjection {
  element: HTMLSpanElement
  replaces: number
  /** The projection's markup — for the line-height class, never for the document. */
  mathml: string
}

/**
 * Where the drawn caret/selection belongs, in JS only — never in document
 * bytes. `from`/`to` are offsets inside the anchor element's own text; an
 * `edge` means the element's boundary instead (boundary carets, the empty
 * slot, the root after a closing bracket).
 */
export interface InkAnchor {
  el: Element
  from: number
  to: number
  edge?: "start" | "end"
}

export interface ActiveInk {
  caret?: InkAnchor
  /** One anchor per painted partial range — never one box across operands. */
  selection?: InkAnchor[]
}

const inkByWidget = new WeakMap<Element, ActiveInk>()

/**
 * Translate the anchor into real geometry: a DOM Range over the original
 * token text (never an equal-width estimate), positioned once the widget is
 * connected — in the plugin's view update, after the editor DOM has settled.
 * Everything is absolute inside the widget: nothing participates in layout,
 * so drawing or moving the caret cannot shift the line, its answer, or the
 * rows around it.
 */
export function positionActiveInk(widget: HTMLElement) {
  const ink = inkByWidget.get(widget)
  if (!ink) return
  const wrect = widget.getBoundingClientRect()
  if (wrect.width === 0 && wrect.height === 0) return

  const tokenRect = (el: Element): DOMRect | null => {
    // A stretched fence is taller than its lone glyph's text range — measure the box.
    if (el.localName === "mo" && el.getAttribute("fence") === "true") {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 || rect.height > 0) return rect
    }
    const text = el.firstChild
    if (text && text.nodeType === Node.TEXT_NODE && el.childNodes.length === 1) {
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, (text.textContent ?? "").length)
      const rect = range.getBoundingClientRect()
      if (rect.width > 0 || rect.height > 0) return rect
    }
    const rect = el.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0 ? rect : null
  }

  const caretX = (anchor: InkAnchor, full: DOMRect): number => {
    if (anchor.edge === "start") return full.left
    if (anchor.edge === "end") return full.right
    const text = anchor.el.firstChild
    if (text && text.nodeType === Node.TEXT_NODE) {
      const len = (text.textContent ?? "").length
      const offset = Math.max(0, Math.min(len, anchor.from))
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, offset)
      const rect = range.getBoundingClientRect()
      if (rect.width > 0 || offset === 0) return offset === 0 ? full.left : rect.right
    }
    // No measurable text: the honest positions are the boundaries.
    return anchor.from <= 0 ? full.left : full.right
  }

  const caretEl = widget.querySelector<HTMLElement>(".np-notation-caret")
  if (caretEl) {
    if (ink.caret) {
      const full = tokenRect(ink.caret.el)
      if (full) {
        caretEl.style.left = `${caretX(ink.caret, full) - wrect.left}px`
        caretEl.style.top = `${full.top - wrect.top}px`
        caretEl.style.height = `${full.height}px`
        caretEl.style.display = "block"
      } else {
        caretEl.style.display = "none"
      }
    } else {
      caretEl.style.display = "none"
    }
  }

  const selEls = [...widget.querySelectorAll<HTMLElement>(".np-notation-selink")]
  selEls.forEach((selEl, i) => {
    const anchor = ink.selection?.[i]
    if (!anchor) {
      selEl.style.display = "none"
      return
    }
    const full = tokenRect(anchor.el)
    const text = anchor.el.firstChild
    if (full && text && text.nodeType === Node.TEXT_NODE) {
      const len = (text.textContent ?? "").length
      const range = document.createRange()
      range.setStart(text, Math.max(0, Math.min(len, anchor.from)))
      range.setEnd(text, Math.max(0, Math.min(len, anchor.to)))
      const rect = range.getBoundingClientRect()
      selEl.style.left = `${rect.left - wrect.left}px`
      selEl.style.top = `${full.top - wrect.top}px`
      selEl.style.width = `${Math.max(1, rect.width)}px`
      selEl.style.height = `${full.height}px`
      selEl.style.display = "block"
    } else {
      selEl.style.display = "none"
    }
  })
}

interface SlotLeaf {
  el: Element
  from: number
  to: number
}

/** Is the caret somewhere an operand is missing? (`1/|`, `x^|`, `sqrt(|)`, `(a)/(|)`, `L =|`, `sqrt(L*48 +| / g)`). */
function missingOperandAt(text: string, caret: number): boolean {
  const before = text.slice(0, caret).replace(/\s+$/, "")
  const after = text.slice(caret).trimStart()
  // After an operator or assignment/comparison (with an operand before it, so
  // a bare leading `-` bullet stays raw text) — unless a real operand already
  // starts right ahead.
  if (/\S\s*(?:[+\-*×·/÷^]|(?<![=<>!])=|:=|==|!=|<=|>=)$/.test(before)) {
    return !after || after.startsWith("=>") || /^[)\],;*×·/÷^]/.test(after)
  }
  // Inside an empty pair: caret after `(` with `)` immediately ahead.
  if (before.endsWith("(") && after.startsWith(")")) return true
  return false
}

/** Shift a source span back over the sentinel, or null when it is the sentinel itself. */
function unshiftSpan(a: number, b: number, sentinelAt: number): [number, number] | null {
  const len = SENTINEL.length
  if (a === sentinelAt && b === sentinelAt + len) return null
  if (a >= sentinelAt + len) return [a - len, b - len]
  if (b <= sentinelAt) return [a, b]
  // Overlapping spans only occur for containers, which are not leaves.
  return [a, Math.max(a, b - len)]
}

function leafTextIsSimple(el: Element): boolean {
  for (const child of el.childNodes) {
    if (child.nodeType !== Node.TEXT_NODE) return false
  }
  return true
}

/**
 * The caret positions around an elided operator — the slash of a fraction or
 * the caret of a power — own no leaf, because the operator itself is invisible
 * in the typeset form. Falling back to raw source there would flash a much
 * wider string for one keystroke of travel, so instead the caret anchors to
 * the operand the position logically belongs to: before the operator, the
 * trailing edge of the left operand's last source-mapped leaf; after it, the
 * leading edge of the right operand's first. Only whitespace may sit between
 * the caret and the operator span — never a parenthesis or string — and only
 * genuinely elided syntax (mfrac/msup) qualifies.
 */
function elidedOperatorCaret(
  math: Element,
  text: string,
  caret: number,
  isLeaf: (el: Element) => boolean,
): InkAnchor | null {
  let best: { anchor: InkAnchor; distance: number } | null = null
  for (const structure of math.querySelectorAll("mfrac[data-slot-from], msup[data-slot-from]")) {
    const opFrom = Number(structure.getAttribute("data-slot-from"))
    const opTo = Number(structure.getAttribute("data-slot-to"))
    if (!Number.isFinite(opFrom) || !Number.isFinite(opTo)) continue
    // The caret must touch the operator span directly or across whitespace only.
    let side: "before" | "after" | null = null
    let distance = 0
    if (caret <= opFrom && /^\s*$/.test(text.slice(caret, opFrom))) {
      side = "before"
      distance = opFrom - caret
    } else if (caret >= opTo && /^\s*$/.test(text.slice(opTo, caret))) {
      side = "after"
      distance = caret - opTo
    } else if (caret >= opFrom && caret <= opTo) {
      // Strictly inside a multi-character operator span: the nearer edge.
      side = caret - opFrom <= opTo - caret ? "before" : "after"
      distance = 0
    }
    if (!side) continue

    // Operand leaves by source offset, never DOM order: everything before the
    // operator belongs to its left operand, everything after to its right.
    const operandLeaves = [...structure.querySelectorAll("[data-slot-from]")]
      .filter((el) => el !== structure && isLeaf(el))
      .map((el) => ({
        el,
        from: Number(el.getAttribute("data-slot-from")),
        to: Number(el.getAttribute("data-slot-to")),
      }))
    let anchor: InkAnchor | null = null
    if (side === "before") {
      const left = operandLeaves.filter((l) => l.to <= opFrom).sort((a, b) => b.to - a.to)[0]
      if (left) anchor = { el: left.el, from: 0, to: 0, edge: "end" }
    } else {
      const right = operandLeaves.filter((l) => l.from >= opTo).sort((a, b) => a.from - b.from)[0]
      if (right) anchor = { el: right.el, from: 0, to: 0, edge: "start" }
    }
    if (anchor && (!best || distance < best.distance)) best = { anchor, distance }
  }
  return best?.anchor ?? null
}

/**
 * Which overlapping leaf owns the caret at a shared boundary. The leaf ending
 * there usually wins — except an opening fence: at `(|12/34` the next digit
 * lands in the numerator, so the leaf starting there is the honest anchor.
 */
function caretLeaf<T extends SlotLeaf>(candidates: T[], caret: number): T | undefined {
  const end = candidates.find((l) => l.to === caret)
  const start = candidates.find((l) => l.from === caret)
  return (
    candidates.find((l) => l.from < caret && caret < l.to) ??
    (end?.el.matches('mo[fence="true"][form="prefix"]') && start ? start : (end ?? start))
  )
}

/**
 * Build the editable projection of one line, or null when the line should be
 * edited as plain source: no structured math, or nowhere honest to draw the
 * caret/selection. `from`/`to` are the selection, relative to the line start.
 */
export function activeNotation(text: string, from: number, to: number, render: RenderLine): ActiveProjection | null {
  if (text.length > MAX_LINE) return null
  if (from < 0 || to > text.length || to < from) return null
  // Inside a string there is no editable structure — nothing to project, and
  // the sentinel parse would be wasted work on every keystroke. Quote parity
  // is the test the engine itself uses.
  if ((text.slice(0, from).match(/"/g)?.length ?? 0) % 2 === 1) return null
  if ((text.slice(0, to).match(/"/g)?.length ?? 0) % 2 === 1) return null
  const collapsed = from === to
  const caret = from

  // A missing operand renders nothing on its own — borrowing the sentinel
  // identifier lets both structured (`1/|`, `sqrt(L*48 +| / g)`) and flat
  // (`L = 1 +|`) lines stay rendered with an empty slot instead of collapsing
  // back to raw monospace mid-typing.
  const wantSentinel = collapsed && missingOperandAt(text, caret)
  let t = render(text)
  let sentinelAt = -1
  if (wantSentinel) {
    const withSentinel = text.slice(0, caret) + SENTINEL + text.slice(caret)
    const s = render(withSentinel)
    if (s) {
      t = s
      sentinelAt = caret
    }
  }
  // Flat valid formulas project too: the glyphs are exactly the ones the
  // inactive line already shows, so clicking `price` or `14.50` changes
  // nothing but the caret. Only synthetic-hole attempts require structure.
  if (!t) return null
  const realReplaces = t.replaces - (sentinelAt >= 0 ? SENTINEL.length : 0)

  const element = document.createElement("span")
  element.className = "np-typeset np-active-notation"
  element.setAttribute("aria-hidden", "true")
  element.contentEditable = "false"
  element.innerHTML = `<math>${t.mathml}</math>`
  const math = element.querySelector("math")!

  // Normalize every source-backed leaf to real data-slot offsets. Numbers keep
  // their ink but get no scrub marker — scrubbing is for inactive lines.
  const leaves: SlotLeaf[] = []
  let slot: { el: Element; pos: number } | null = null
  for (const el of math.querySelectorAll("[data-np-src], [data-np-k]")) {
    let a = -1
    let b = -1
    const k = el.getAttribute("data-np-k")
    if (k !== null) {
      const n = t.numbers[Number(k)]
      if (n) {
        a = n.start
        b = n.start + n.text.length
      }
    } else {
      const raw = el.getAttribute("data-np-src")
      if (raw) {
        const parts = raw.split(":").map(Number)
        if (parts.length === 2 && parts.every(Number.isFinite)) [a, b] = parts
      }
    }
    el.removeAttribute("data-np-src")
    el.removeAttribute("data-np-k")
    if (a < 0) continue
    if (sentinelAt >= 0) {
      const shifted = unshiftSpan(a, b, sentinelAt)
      if (shifted === null) {
        // The sentinel itself becomes the empty slot box — exact span or nothing.
        const box = document.createElementNS(MATH_NS, "mrow")
        box.setAttribute("class", "np-notation-slot")
        box.setAttribute("data-slot-from", String(caret))
        box.setAttribute("data-slot-to", String(caret))
        const hole = document.createElementNS(MATH_NS, "mspace")
        hole.setAttribute("class", "np-notation-hole")
        hole.setAttribute("width", "0.55em")
        hole.setAttribute("height", "0.8em")
        hole.setAttribute("depth", "0.15em")
        box.appendChild(hole)
        el.replaceWith(box)
        slot = { el: box, pos: caret }
        continue
      }
      ;[a, b] = shifted
    }
    ;(el as HTMLElement).dataset.slotFrom = String(a)
    ;(el as HTMLElement).dataset.slotTo = String(b)
    leaves.push({ el, from: a, to: b })
  }

  // The sentinel was borrowed for exactly one purpose — if no exact slot
  // materialized, the virtual render cannot be trusted. Discard the attempt.
  if (sentinelAt >= 0 && !slot) return null

  // Only true leaves (no mapped descendants) are click/edit targets: an mfrac
  // or msup carries its operator's span and is a container, never a leaf.
  const isLeaf = isSlotLeaf

  // The caret and partial selections never enter the math: they are drawn by
  // an absolutely positioned overlay (positionActiveInk) anchored to the real
  // token element, so nothing in the line's layout moves when they appear or
  // travel. Only the empty slot's hole stays in flow — it represents missing
  // content, not the caret.
  const ink: ActiveInk = {}

  // Beside a typed bracket its pair lights up — paint only, the same width.
  if (collapsed) {
    let bestGroup: Element | null = null
    for (const group of math.querySelectorAll(".np-group")) {
      const first = group.firstElementChild
      const last = group.lastElementChild
      if (!first || !last || first === last) continue
      const spans = [first, last].map((el) => [
        Number((el as HTMLElement).dataset.slotFrom),
        Number((el as HTMLElement).dataset.slotTo),
      ])
      if (spans.some(([a, b]) => !Number.isFinite(a) || !Number.isFinite(b))) continue
      const touches = spans.some(([a, b]) => caret === a || caret === b)
      if (!touches) continue
      // The innermost matching group wins — its fences are closest to the caret.
      if (!bestGroup || bestGroup.contains(group)) bestGroup = group
    }
    if (bestGroup) {
      bestGroup.firstElementChild?.classList.add("np-matched-fence")
      bestGroup.lastElementChild?.classList.add("np-matched-fence")
    }
  }

  if (collapsed) {
    if (slot && caret === slot.pos) {
      // Inside the empty slot: the caret anchors to the hole's leading edge.
      const hole = slot.el.querySelector(".np-notation-hole")
      if (hole) ink.caret = { el: hole, from: 0, to: 0, edge: "start" }
    } else if (caret > realReplaces) {
      // The caret sits in the raw suffix (the answer arrow, a note after the
      // formula): the prefix may project, but no caret is drawn inside it —
      // the visible native caret in the suffix is the honest one.
    } else {
      const containing = leaves.filter((l) => isLeaf(l.el) && caret >= l.from && caret <= l.to)
      const leaf = caretLeaf(containing, caret)
      if (leaf) {
        const simple = leafTextIsSimple(leaf.el) && leaf.to - leaf.from === (leaf.el.textContent ?? "").length
        const interior = caret > leaf.from && caret < leaf.to
        if (!interior || simple) {
          ink.caret = interior
            ? { el: leaf.el, from: caret - leaf.from, to: caret - leaf.from }
            : { el: leaf.el, from: 0, to: 0, edge: caret === leaf.from ? "start" : "end" }
        }
      }
      if (!ink.caret) {
        // Exactly at the start or end of a mapped structured call — a radical
        // or series — the caret anchors to that structure's own edge.
        const edge = leaves.find((l) => (caret === l.from || caret === l.to) && l.el.matches(CALL_STRUCTURE))
        if (edge) ink.caret = { el: edge.el, from: 0, to: 0, edge: caret === edge.from ? "start" : "end" }
      }
      if (!ink.caret) {
        // Positions around an elided `/` or `^` belong to the operand beside
        // them — the fraction or power stays projected while travelling through.
        ink.caret = elidedOperatorCaret(math, text, caret, isLeaf) ?? undefined
      }
      if (!ink.caret && caret === realReplaces && /[)\]]/.test(text[caret - 1] ?? "")) {
        // Exactly at the formula end after an outer closer no leaf owns:
        // anchor to the closer's own bounding box, not an in-flow node.
        const closer = math.lastElementChild ?? math
        ink.caret = { el: closer, from: 0, to: 0, edge: "end" }
      }
      if (!ink.caret) {
        // Caret resting in pure whitespace between mapped leaves (e.g. pressing
        // Space inside `2  * pi`): anchor to the adjacent leaf so pressing
        // Space never collapses a rendered formula back to raw monospace.
        const prev = leaves.filter((l) => isLeaf(l.el) && l.to <= caret).sort((a, b) => b.to - a.to)[0]
        const next = leaves.filter((l) => isLeaf(l.el) && l.from >= caret).sort((a, b) => a.from - b.from)[0]
        if (prev && /^\s+$/.test(text.slice(prev.to, caret))) {
          ink.caret = { el: prev.el, from: 0, to: 0, edge: "end" }
        } else if (next && /^\s+$/.test(text.slice(caret, next.from))) {
          ink.caret = { el: next.el, from: 0, to: 0, edge: "start" }
        }
      }
      if (!ink.caret) return null
    }
  } else {
    // A selection is honest when everything it covers is painted: whole tokens
    // mark their glyph, partial tokens paint exactly the covered characters,
    // and a fully covered fraction or power marks as one object. Anything else
    // — a gap of unpainted syntax, the suffix boundary, a lone operator —
    // selects plain source, where the native highlight never lies.
    if (to > realReplaces && from < realReplaces) return null
    if (from >= realReplaces) {
      // Entirely inside the raw suffix: the native selection shows there.
    } else {
      // Coverage is marked ONLY by what will actually be painted: whole
      // leaves, partial simple leaves, and the mapped spans genuinely owned by
      // a fully selected fraction/power subtree. A selected character of real
      // syntax with no paint over it is invisible ink — the projection must
      // not hide its deletion, so unpainted structural spans never count.
      const containers = leaves.filter(
        (l) => l.el.matches(CALL_STRUCTURE) || (/^(mfrac|msup)$/i.test(l.el.localName) && !isLeaf(l.el)),
      )
      const containerCovered = (c: SlotLeaf) => {
        if (!(c.from >= from && c.to <= to)) return false
        if (c.el.matches(CALL_STRUCTURE)) return true // Its span is the whole written call.
        const inner = leaves.filter((l) => l.el !== c.el && c.el.contains(l.el))
        return inner.length > 0 && inner.every((l) => l.from >= from && l.to <= to)
      }
      const markedContainers = containers.filter(containerCovered)
      // Outermost first: a nested covered container is part of its parent.
      const topContainers = markedContainers.filter(
        (c) => !markedContainers.some((o) => o !== c && o.el.contains(c.el)),
      )
      const inMarkedContainer = (l: SlotLeaf) => topContainers.some((c) => c.el.contains(l.el))
      // Only an operator alone inside a structure is never a selection.
      if (topContainers.length === 0) {
        const structural = leaves.filter((l) => !isLeaf(l.el) && l.from < to && l.to > from)
        const anyLeafPainted = leaves.some((l) => isLeaf(l.el) && l.from < to && l.to > from)
        if (structural.length > 0 && !anyLeafPainted) return null
      }

      const coverage = new Uint8Array(to - from)
      const anchors: InkAnchor[] = []
      for (const c of topContainers) {
        c.el.setAttribute("class", `${c.el.getAttribute("class") ?? ""} np-notation-selected`.trim())
        // The container paints as one object: its own operator span and every
        // mapped span inside it are genuinely owned coverage.
        for (const owned of [c, ...leaves.filter((l) => l.el !== c.el && c.el.contains(l.el))]) {
          for (let pos = Math.max(owned.from, from); pos < Math.min(owned.to, to); pos++) coverage[pos - from] = 1
        }
      }
      for (const l of leaves) {
        if (!isLeaf(l.el) || inMarkedContainer(l)) continue
        const a = Math.max(from, l.from)
        const b = Math.min(to, l.to)
        if (a >= b) continue
        const wholeToken = a === l.from && b === l.to
        const simple = leafTextIsSimple(l.el) && l.to - l.from === (l.el.textContent ?? "").length
        if (wholeToken) {
          l.el.setAttribute("class", `${l.el.getAttribute("class") ?? ""} np-notation-selected`.trim())
          for (let pos = a; pos < b; pos++) coverage[pos - from] = 1
        } else if (simple) {
          // The overlay highlights exactly the selected characters; the token
          // itself stays one intact node, so its kerning never changes.
          anchors.push({ el: l.el, from: a - l.from, to: b - l.from })
          for (let pos = a; pos < b; pos++) coverage[pos - from] = 1
        }
        // A partial complex leaf cannot be represented: it neither paints nor
        // marks coverage — the scan below then falls back honestly.
      }
      for (let pos = from; pos < to; pos++) {
        if (coverage[pos - from]) continue
        // Interior whitespace between painted spans is fine, but unmapped
        // leading/trailing whitespace is invisible source — never hide it.
        if (!/\s/.test(text[pos])) return null
        const paintBefore = coverage.subarray(0, pos - from).some(Boolean)
        const paintAfter = coverage.subarray(pos - from + 1).some(Boolean)
        if (!(paintBefore && paintAfter)) return null
      }
      if (
        topContainers.length === 0 &&
        anchors.length === 0 &&
        !leaves.some((l) => isLeaf(l.el) && l.el.classList.contains("np-notation-selected"))
      ) {
        // Nothing painted at all — the honest selection is the native one.
        return null
      }
      if (anchors.length) ink.selection = anchors
    }
  }

  // Structure focus: the innermost fraction, radical, power or series that
  // holds the caret lights up as one object. A caret on a structure's own
  // outer edge is outside it, so nothing lights up there.
  if (collapsed && ink.caret && !(ink.caret.edge && ink.caret.el.matches(CALL_STRUCTURE))) {
    const focus = ink.caret.el.closest(STRUCTURE_FOCUS)
    if (focus && focus !== math && math.contains(focus)) {
      focus.setAttribute("class", `${focus.getAttribute("class") ?? ""} np-struct-focus`.trim())
    }
  }

  // The overlay is allocated once the paint count is known: one highlight
  // element per partial range, so nothing ever boxes across operands.
  element.appendChild(
    (() => {
      const overlay = document.createElement("span")
      overlay.className = "np-notation-ink"
      overlay.setAttribute("aria-hidden", "true")
      const count = ink.selection?.length ?? 0
      for (let i = 0; i < count; i++) {
        const sel = document.createElement("span")
        sel.className = "np-notation-selink"
        overlay.appendChild(sel)
      }
      const caretEl = document.createElement("span")
      caretEl.className = "np-notation-caret"
      overlay.appendChild(caretEl)
      return overlay
    })(),
  )

  inkByWidget.set(element, ink)
  return { element, replaces: realReplaces, mathml: t.mathml }
}

interface Hit {
  from: number
  to: number
}

function leavesOf(span: HTMLElement): { el: Element; from: number; to: number; leaf: boolean }[] {
  const out: { el: Element; from: number; to: number; leaf: boolean }[] = []
  for (const el of span.querySelectorAll<HTMLElement>("[data-slot-from]")) {
    const from = Number(el.dataset.slotFrom)
    const to = Number(el.dataset.slotTo)
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue
    out.push({ el, from, to, leaf: isSlotLeaf(el) })
  }
  return out
}

interface CallBounds {
  el: Element
  outerStart: number
  outerEnd: number
  innerStart: number
  innerEnd: number
}

function callStructureBounds(entries: { el: Element; from: number; to: number; leaf: boolean }[]): CallBounds[] {
  const calls: CallBounds[] = []
  for (const entry of entries) {
    if (!entry.el.matches(CALL_STRUCTURE)) continue
    let innerStart = Number.POSITIVE_INFINITY
    let innerEnd = Number.NEGATIVE_INFINITY
    for (const d of entries) {
      if (d.el === entry.el || !entry.el.contains(d.el)) continue
      if (d.from > entry.from && d.to < entry.to) {
        if (d.from < innerStart) innerStart = d.from
        if (d.to > innerEnd) innerEnd = d.to
      }
    }
    if (innerStart <= innerEnd) {
      calls.push({
        el: entry.el,
        outerStart: entry.from,
        outerEnd: entry.to,
        innerStart,
        innerEnd,
      })
    }
  }
  return calls
}

/**
 * Horizontal arrows across what the projection hides: one key crosses a
 * compact glyph's spelling, enters/exits a rendered call structure (`sqrt`,
 * `cbrt`, `root`, `sum`/`prod`) without exposing hidden call syntax, crosses
 * the elided `/`/`÷`/`^` bridge (whitespace included), and swaps an exactly
 * selected operand leaf for its bridge neighbour. Everything else keeps its
 * native behavior.
 */
export function horizontalSlotTarget(
  span: HTMLElement,
  text: string,
  from: number,
  to: number,
  direction: -1 | 1,
): { from: number; to: number } | null {
  const entries = leavesOf(span)

  if (from === to) {
    for (const l of entries) {
      if (!isCompactGlyph(l.el, l.from, l.to)) continue
      if (direction === 1 && from >= l.from && from < l.to) return { from: l.to, to: l.to }
      if (direction === -1 && from > l.from && from <= l.to) return { from: l.from, to: l.from }
    }

    // Rendered call structures (`sqrt(...)`, `cbrt(...)`, `root(...)`, `sum(...)`):
    // step cleanly into/out of inner operands and across argument commas in one
    // key so arrowing never steps into hidden `sqrt(` or `)` syntax.
    const calls = callStructureBounds(entries)
    if (calls.length) {
      if (direction === 1) {
        // Enter from outer left edge (outermost call matching `outerStart`).
        const entering = calls
          .filter((c) => from >= c.outerStart && from < c.innerStart)
          .sort((a, b) => b.outerEnd - b.outerStart - (a.outerEnd - a.outerStart))[0]
        if (entering) return { from: entering.innerStart, to: entering.innerStart }

        // Exit from inner right edge (innermost call matching `innerEnd`).
        const exiting = calls
          .filter((c) => from >= c.innerEnd && from < c.outerEnd)
          .sort((a, b) => a.outerEnd - a.outerStart - (b.outerEnd - b.outerStart))[0]
        if (exiting) return { from: exiting.outerEnd, to: exiting.outerEnd }

        // Cross an unmapped `, ` argument separator inside a call (e.g. `root(x, 3)`).
        if (calls.some((c) => from > c.outerStart && from < c.outerEnd)) {
          const comma = /^\s*,\s*/.exec(text.slice(from))
          if (comma) return { from: from + comma[0].length, to: from + comma[0].length }
        }
      } else {
        // Enter from outer right edge (outermost call matching `outerEnd`).
        const entering = calls
          .filter((c) => from > c.innerEnd && from <= c.outerEnd)
          .sort((a, b) => b.outerEnd - b.outerStart - (a.outerEnd - a.outerStart))[0]
        if (entering) return { from: entering.innerEnd, to: entering.innerEnd }

        // Exit from inner left edge (innermost call matching `innerStart`).
        const exiting = calls
          .filter((c) => from > c.outerStart && from <= c.innerStart)
          .sort((a, b) => a.outerEnd - a.outerStart - (b.outerEnd - b.outerStart))[0]
        if (exiting) return { from: exiting.outerStart, to: exiting.outerStart }

        // Cross an unmapped `, ` argument separator backwards inside a call.
        if (calls.some((c) => from > c.outerStart && from < c.outerEnd)) {
          const comma = /\s*,\s*$/.exec(text.slice(0, from))
          if (comma) return { from: from - comma[0].length, to: from - comma[0].length }
        }
      }
    }

    // Commit movement inside a projected token before an evaluation repaint
    // can overwrite the browser's still-pending selectionchange.
    const next = from + direction
    const lo = Math.min(from, next),
      hi = Math.max(from, next)
    const token = entries.find((l) => l.leaf && l.from <= lo && hi <= l.to && l.el.matches("mi,mn"))
    if (token) {
      const value = token.el.textContent ?? ""
      if (/^[A-Za-z0-9_.,]+$/.test(value) && value === text.slice(token.from, token.to)) return { from: next, to: next }
    }
  }

  for (const structure of entries) {
    if (structure.el.localName !== "mfrac" && structure.el.localName !== "msup") continue
    const opText = text.slice(structure.from, structure.to)
    const op = structure.el.localName === "mfrac" ? opText === "/" || opText === "÷" : opText === "^"
    if (!op) continue
    let left = structure.from
    let right = structure.to
    while (left > 0 && /\s/.test(text[left - 1])) left--
    while (right < text.length && /\s/.test(text[right])) right++

    if (from === to) {
      if (direction === -1 && left < from && from <= right) return { from: left, to: left }
      if (direction === 1 && left <= from && from < right) return { from: right, to: right }
      continue
    }

    if (direction === -1 ? from !== right : to !== left) continue
    const [lhs, rhs] = structure.el.children
    if (!lhs || !rhs) continue
    const operand = (l: (typeof entries)[number]) => l.leaf && l.el.matches("mi,mn")
    const before = entries.find((l) => l.to === left && operand(l) && lhs.contains(l.el))
    const after = entries.find((l) => l.from === right && operand(l) && rhs.contains(l.el))
    const [source, target] = direction === -1 ? [after, before] : [before, after]
    if (source?.from === from && source.to === to && target) return { from: target.from, to: target.to }
  }
  return null
}

export type CallDeleteAction =
  | { kind: "select"; from: number; to: number }
  | { kind: "replace"; from: number; to: number; text: string; caret: number }

/**
 * When returning a line from raw-source editing to rendered notation, the caret
 * may be resting inside syntax that the rendered form hides (e.g. `cbrt|(x)`
 * or `p|i`). Snap to the nearest renderable boundary so the line always renders
 * cleanly on toggle.
 */
export function nearestRenderableOffset(text: string, caret: number, render: RenderLine): number {
  if (activeNotation(text, caret, caret, render)) return caret
  const t = render(text)
  if (!t) return caret
  const probe = document.createElement("span")
  probe.innerHTML = `<math>${t.mathml}</math>`
  const candidates = new Set<number>()
  for (const el of probe.querySelectorAll("[data-np-src], [data-np-k]")) {
    const k = el.getAttribute("data-np-k")
    if (k !== null) {
      const n = t.numbers[Number(k)]
      if (n) {
        candidates.add(n.start)
        candidates.add(n.start + n.text.length)
      }
      continue
    }
    const raw = el.getAttribute("data-np-src")
    if (!raw) continue
    const parts = raw.split(":").map(Number)
    if (parts.length === 2 && parts.every(Number.isFinite)) {
      candidates.add(parts[0])
      candidates.add(parts[1])
    }
  }
  let best = caret
  let bestDist = Number.POSITIVE_INFINITY
  for (const pos of candidates) {
    const dist = Math.abs(pos - caret)
    // Prefer stepping forward on ties (e.g. `cbrt|(x)` -> `cbrt(|x)`).
    if (dist < bestDist || (dist === bestDist && pos > best)) {
      if (activeNotation(text, pos, pos, render)) {
        best = pos
        bestDist = dist
      }
    }
  }
  return best
}

/**
 * Clean Backspace / Delete at the hidden syntax boundaries of a rendered call
 * (`sqrt(...)`, `cbrt(...)`, `root(...)`, `sum(...)`):
 * - Backspace at the start of `sqrt(|x)` unwraps `sqrt(x)` → `x` (or deletes empty `sqrt()`).
 * - Backspace right after `sqrt(x)|` (or Delete right before `|sqrt(x)`) selects
 *   the whole call as one object (or deletes empty `sqrt()` immediately) instead
 *   of stranding an unmatched parenthesis.
 */
export function callStructureDeleteTarget(
  span: HTMLElement,
  text: string,
  caret: number,
  direction: -1 | 1,
): CallDeleteAction | null {
  const calls = callStructureBounds(leavesOf(span))
  if (!calls.length) return null

  const unwrapSingleArg = (call: CallBounds, caretAtEnd: boolean): CallDeleteAction | null => {
    const prefix = text.slice(call.outerStart, call.innerStart)
    if (!/^(?:sqrt|cbrt)\(\s*$/.test(prefix) || text[call.outerEnd - 1] !== ")") return null
    const inner = text.slice(call.innerStart, call.outerEnd - 1).trimEnd()
    return {
      kind: "replace",
      from: call.outerStart,
      to: call.outerEnd,
      text: inner,
      caret: caretAtEnd ? call.outerStart + inner.length : call.outerStart,
    }
  }

  if (direction === -1) {
    // At inner start of a radical (`sqrt(|x)`): unwrap cleanly.
    const inner = calls
      .filter((c) => caret === c.innerStart)
      .sort((a, b) => a.outerEnd - a.outerStart - (b.outerEnd - b.outerStart))[0]
    if (inner) {
      const unwrapped = unwrapSingleArg(inner, false)
      if (unwrapped) return unwrapped
    }
    // Right after outer end (`sqrt(x)|`): delete if empty, else select whole call.
    const outer = calls
      .filter((c) => caret === c.outerEnd)
      .sort((a, b) => b.outerEnd - b.outerStart - (a.outerEnd - a.outerStart))[0]
    if (outer) {
      if (outer.innerStart === outer.innerEnd) {
        return { kind: "replace", from: outer.outerStart, to: outer.outerEnd, text: "", caret: outer.outerStart }
      }
      return { kind: "select", from: outer.outerStart, to: outer.outerEnd }
    }
  } else {
    // Right before outer start (`|sqrt(x)`): delete if empty, else select whole call.
    const outer = calls
      .filter((c) => caret === c.outerStart)
      .sort((a, b) => b.outerEnd - b.outerStart - (a.outerEnd - a.outerStart))[0]
    if (outer) {
      if (outer.innerStart === outer.innerEnd) {
        return { kind: "replace", from: outer.outerStart, to: outer.outerEnd, text: "", caret: outer.outerStart }
      }
      return { kind: "select", from: outer.outerStart, to: outer.outerEnd }
    }
    // At inner end right before hidden `)` (`sqrt(x|)`): unwrap cleanly.
    const inner = calls
      .filter((c) => caret === c.innerEnd)
      .sort((a, b) => a.outerEnd - a.outerStart - (b.outerEnd - b.outerStart))[0]
    if (inner) {
      const unwrapped = unwrapSingleArg(inner, true)
      if (unwrapped) return unwrapped
    }
  }

  return null
}

/** Map pointer coordinates inside the projection to a source character range. */
export function clickOffsetInProjection(span: HTMLElement, e: MouseEvent): Hit {
  const symbol = callSymbolHit(span, e)
  if (symbol) return symbol
  const leaves = leavesOf(span).filter((l) => l.leaf)
  const hit = (e.target as Element | null)?.closest<HTMLElement>("[data-slot-from]")
  const hitEntry = hit ? (leaves.find((l) => l.el === hit) ?? null) : null
  if (hitEntry) {
    if (e.detail >= 2) return { from: hitEntry.from, to: hitEntry.to }
    const rect = hit!.getBoundingClientRect()
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5
    const pos = tokenOffset(hit!, hitEntry.from, hitEntry.to, ratio)
    return { from: pos, to: pos }
  }
  let best: { entry: (typeof leaves)[number]; rect: DOMRect; dist: number } | null = null
  for (const entry of leaves) {
    const rect = entry.el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue
    const dx = e.clientX < rect.left ? rect.left - e.clientX : e.clientX > rect.right ? e.clientX - rect.right : 0
    const dy = e.clientY < rect.top ? rect.top - e.clientY : e.clientY > rect.bottom ? e.clientY - rect.bottom : 0
    const dist = dx * dx + dy * dy * 2.5
    if (!best || dist < best.dist) best = { entry, rect, dist }
  }
  if (best) {
    const { entry, rect } = best
    if (e.detail >= 2) return { from: entry.from, to: entry.to }
    if (e.clientX <= rect.left) return { from: entry.from, to: entry.from }
    if (e.clientX >= rect.right) return { from: entry.to, to: entry.to }
    const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5
    const pos = tokenOffset(entry.el, entry.from, entry.to, ratio)
    return { from: pos, to: pos }
  }
  return { from: 0, to: 0 }
}

/**
 * Pointer hit on a structure's own symbol: the ∑/∏ largeop of a series, or the
 * radical hook. Never an inner operand, never the authored or synthetic index,
 * never the overbar right of the hook, never outside the span — those keep
 * their ordinary mapping.
 */
export function callSymbolHit(span: HTMLElement, e: MouseEvent): Hit | null {
  const target = e.target
  if (!(target instanceof Element) || !span.contains(target)) return null
  let call: Element | null = null
  if (target.matches(".np-series > munderover > mo[largeop]")) call = target.closest(".np-series")
  else if (
    target.matches("msqrt,mroot") &&
    target.firstElementChild &&
    e.clientX < target.firstElementChild.getBoundingClientRect().left
  )
    call = target
  if (!call) return null

  const raw = call.getAttribute("data-np-src")?.split(":") ?? [
    call.getAttribute("data-slot-from"),
    call.getAttribute("data-slot-to"),
  ]
  if (raw.length !== 2 || raw.some((v) => v === null)) return null
  const [from, to] = raw.map(Number)
  return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to
    ? { from, to: e.detail >= 2 ? to : from }
    : null
}

/** The innermost structure with a vertical neighbour wins; otherwise leave the key to the editor. */
export function verticalSlotTarget(span: HTMLElement, caret: number, direction: "up" | "down"): number | null {
  const entries = leavesOf(span)
  const candidates = entries.filter((l) => l.leaf && caret >= l.from && caret <= l.to)
  const source = caretLeaf(candidates, caret)
  if (!source) return null

  // The first leaf inside the destination root — column position within the
  // source leaf is preserved, clamped by the destination length. Column zero
  // is a real position: the first character stays the first character.
  const placeIn = (root: Element): number | null => {
    const inside = entries.filter((l) => l.leaf && (l.el === root || root.contains(l.el)))
    // Land inside a real operand, not before a grouping fence.
    const isFence = (el: Element) => el.localName === "mo" && el.getAttribute("fence") === "true"
    const target = inside.find((l) => !isFence(l.el)) ?? inside[0]
    if (!target) return null
    return target.from + Math.min(Math.max(0, caret - source.from), Math.max(0, target.to - target.from))
  }

  for (let p: Element | null = source.el; p && p !== span; p = p.parentElement) {
    const par: Element | null = p.parentElement
    if (!par) break
    // Fraction: numerator then denominator.
    if (par.tagName === "mfrac" || par.localName === "mfrac") {
      const [num, den]: (Element | undefined)[] = [...par.children]
      if (num && den) {
        if (direction === "down" && p === num) {
          const at = placeIn(den)
          if (at !== null) return at
        }
        if (direction === "up" && p === den) {
          const at = placeIn(num)
          if (at !== null) return at
        }
      }
    }
    // Power: base then exponent — the exponent sits above.
    if (par.localName === "msup" || par.localName === "msubsup") {
      const children: Element[] = [...par.children]
      const base = children[0]
      const exponent = children[children.length - 1]
      if (base && exponent && base !== exponent) {
        if (direction === "up" && p === base) {
          const at = placeIn(exponent)
          if (at !== null) return at
        }
        if (direction === "down" && p === exponent) {
          const at = placeIn(base)
          if (at !== null) return at
        }
      }
    }
    // Subscript: base then subscript — the subscript sits below.
    if (par.localName === "msub") {
      const [base, sub]: (Element | undefined)[] = [...par.children]
      if (base && sub) {
        if (direction === "down" && p === base) {
          const at = placeIn(sub)
          if (at !== null) return at
        }
        if (direction === "up" && p === sub) {
          const at = placeIn(base)
          if (at !== null) return at
        }
      }
    }
    // Series: the body sits right of the limits; upper above, lower below.
    // At `par` the immediate child is the limits or the body — never a
    // lower/upper descendant — so membership decides by containment.
    if (par.matches("mrow.np-series")) {
      const [limits, body] = [...par.children] as (Element | undefined)[]
      const lower = limits?.children[1]
      const upper = limits?.children[2]
      const target =
        p === body
          ? direction === "up"
            ? upper
            : lower?.lastElementChild
          : (direction === "up" && lower?.contains(source.el)) || (direction === "down" && upper?.contains(source.el))
            ? body
            : null
      if (target) {
        const at = placeIn(target)
        if (at !== null) return at
      }
    }
    // Radical with an authored index: radicand up to the index, index down
    // into the radicand. A synthetic index (cbrt's generated 3) has no source
    // target — placeIn falls through honestly.
    if (par.localName === "mroot") {
      const [radicand, index] = [...par.children] as (Element | undefined)[]
      if (radicand && index) {
        if (direction === "up" && radicand.contains(p)) {
          const at = placeIn(index)
          if (at !== null) return at
        }
        if (direction === "down" && index.contains(p)) {
          const at = placeIn(radicand)
          if (at !== null) return at
        }
      }
    }
    // Matrix: same column, previous/next row — rows of this table only.
    if (p.localName === "mtd" && par.localName === "mtr") {
      const table = par.parentElement
      if (table?.localName === "mtable") {
        const rows = [...table.children].filter((r) => (r as Element).localName === "mtr")
        const rowIndex = rows.indexOf(par)
        const colIndex = [...par.children].indexOf(p)
        const targetRow = rows[rowIndex + (direction === "down" ? 1 : -1)]
        const targetCell = targetRow?.children[colIndex]
        if (targetCell) {
          const at = placeIn(targetCell)
          if (at !== null) return at
        }
      }
    }
  }
  return null
}
