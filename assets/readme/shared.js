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

// The render script waits for this before taking the screenshot.
document.fonts.ready.then(() =>
  requestAnimationFrame(() => {
    document.body.dataset.ready = "1"
  }),
)
