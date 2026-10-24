/** Single source for the app icon (also used to render PNGs at build time). */
const GLYPHS = `
  <g stroke="#FBF8F1" stroke-width="34" stroke-linecap="round">
    <path d="M132 176h88M176 132v88"/><path d="M292 176h88"/><path d="M144 304l64 64M208 304l-64 64"/>
  </g>
  <rect x="262" y="282" width="148" height="108" rx="18" fill="#F6DD5E" transform="rotate(-4 336 336)"/>
  <g stroke="#26306B" stroke-width="28" stroke-linecap="round"><path d="M298 316h76M298 356h76"/></g>`

export function iconSvg({ maskable = false } = {}) {
  const body = maskable
    ? `<rect width="512" height="512" fill="#3E54C8"/><g transform="translate(51.2 51.2) scale(0.8)">${GLYPHS}</g>`
    : `<rect width="512" height="512" rx="116" fill="#3E54C8"/>${GLYPHS}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`
}

export function iconDataUri(opts?: { maskable?: boolean }) {
  return `data:image/svg+xml;base64,${Buffer.from(iconSvg(opts)).toString("base64")}`
}
