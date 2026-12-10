// Theme from ?theme=dark, and the app icon (same geometry as public/icons/icon.svg).
document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light"

const ICON = `
<svg viewBox="0 0 512 512" aria-hidden="true">
  <rect width="512" height="512" rx="116" fill="#20283A"/>
  <rect x="1.5" y="1.5" width="509" height="509" rx="115" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="3"/>
  <g stroke="#FAF7F0" stroke-width="34" stroke-linecap="round">
    <path d="M132 176h88M176 132v88"/><path d="M292 176h88"/><path d="M144 304l64 64M208 304l-64 64"/>
  </g>
  <rect x="262" y="282" width="148" height="108" rx="18" fill="#F4DA68" transform="rotate(-4 336 336)"/>
  <g stroke="#242218" stroke-width="28" stroke-linecap="round"><path d="M298 316h76M298 356h76"/></g>
</svg>`

for (const el of document.querySelectorAll("[data-icon]")) {
  el.innerHTML = ICON
  const s = el.getAttribute("data-icon")
  el.firstElementChild.setAttribute("width", s)
  el.firstElementChild.setAttribute("height", s)
}

// A name directly followed by "=" at the start of a line is a definition.
for (const line of document.querySelectorAll(".line > math, .graph-head > math:first-child")) {
  const first = line.firstElementChild
  const next = first?.nextElementSibling
  if (first?.matches(".v, .f") && (next?.textContent === "=" || next?.textContent === "(")) first.classList.add("def")
}

// Write on the lines. Every row of text inside a sheet of paper is pushed down
// until its baseline sits exactly on a grid line, the way handwriting sits on
// ruled paper. Rows are processed top to bottom, so each push carries down.
const PITCH = 24 // must match the .paper grid in base.css
const SLACK = 8
const ROWS = [
  ".line", // notebook lines (flex, baseline-aligned)
  ".card header",
  ".card p.lede",
  ".actions",
  ".graph-head",
  ".work > .row",
  ".steps > .row",
].join(", ")

function offsetIn(el, paper) {
  let y = 0
  for (let n = el; n && n !== paper; n = n.offsetParent) y += n.offsetTop
  return y
}

// Minimum distance from the previous baseline, in grid rows.
const MIN_ROWS = [
  [".line, .actions, .graph-head", 2],
  [".row, .card p.lede", 1],
]

function snapPaper(paper) {
  let prev = -Infinity
  let prevTall = false
  for (const row of paper.querySelectorAll(ROWS)) {
    const tall = !!row.querySelector("mfrac")
    const probe = document.createElement("span")
    probe.style.cssText = "display:inline-block;width:0;height:0"
    // Rows are baseline-aligned, so an empty inline-block sits on the baseline.
    row.prepend(probe)
    const base = offsetIn(probe, paper)
    probe.remove()
    let rows = MIN_ROWS.find(([sel]) => row.matches(sel))?.[1] ?? 1
    // Two fractions in a row: one row for the denominator, one for the numerator.
    if (tall && prevTall) rows = Math.max(rows, 3)
    // A row may move up into the empty part of its own line box (SLACK), but
    // never closer than its minimum number of grid rows to the previous line.
    // Fractions fill their line box, so neither they nor the row after them may borrow space.
    const slack = tall || prevTall ? 0 : SLACK
    const floor = Math.max(base - slack, prev + rows * PITCH)
    const target = Math.ceil((floor - 1) / PITCH) * PITCH + 1
    const delta = target - base
    if (Math.abs(delta) > 0.01) row.style.setProperty("margin-top", `${delta}px`, "important")
    // Multi-line paragraphs: their last line is what the next row clears.
    prevTall = tall
    prev = target + (row.matches("p") ? Math.round(row.offsetHeight / PITCH - 1) * PITCH : 0)
  }
}

function baselineOf(el, paper) {
  const probe = document.createElement("span")
  probe.style.cssText = "display:inline-block;width:0;height:0"
  el.prepend(probe)
  const y = offsetIn(probe, paper)
  probe.remove()
  return y
}

// Margin notes sit on the same line as the thing they point at.
function placeNotes(paper) {
  for (const note of paper.querySelectorAll(".note[data-beside]")) {
    const target = paper.querySelector(note.dataset.beside)
    const line = target.closest(".line") ?? target
    const want = baselineOf(line, paper)
    note.style.top = "0px"
    note.style.top = `${want - baselineOf(note, paper)}px`
  }
  for (const note of paper.querySelectorAll(".note[data-below]")) {
    const target = paper.querySelector(note.dataset.below)
    const bottom = offsetIn(target, paper) + target.offsetHeight
    const reach = Number(note.dataset.reach ?? 64)
    note.style.top = "0px"
    const firstBaseline = baselineOf(note, paper)
    const want = Math.ceil((bottom + reach - 1) / PITCH) * PITCH + 1
    note.style.top = `${want - firstBaseline}px`
    const arrow = note.querySelector("svg")
    if (arrow) {
      // Stretch the arrow so its tip lands just under the target.
      const noteTop = want - firstBaseline
      const tip = bottom + 6
      arrow.style.top = `${tip - noteTop}px`
      arrow.setAttribute("height", String(Math.max(28, noteTop - tip - 6)))
    }
  }
}

// The render script waits for this before taking the screenshot.
document.fonts.ready.then(() =>
  requestAnimationFrame(() => {
    for (const paper of document.querySelectorAll(".paper")) {
      snapPaper(paper)
      placeNotes(paper)
    }
    window.afterLayout?.()
    requestAnimationFrame(() => {
      document.body.dataset.ready = "1"
    })
  }),
)
