/**
 * Every named quantity has a hue of its own, but it is shown only where it
 * carries meaning: the tint that follows a symbol through the page while the
 * caret (or the Values panel) is on it, and the curve the selection graph
 * draws for it. At rest the page uses roles instead — one accent for
 * definitions, plain ink for uses — so a notebook never turns into a palette.
 * Hues come from a curated set that stays legible as chip tints in both
 * themes; the name alone picks one, so it never changes between sessions.
 */
const HUES = [252, 160, 28, 305, 75, 200, 350, 135, 275, 52] as const

export function symbolHue(name: string): number {
  let hash = 2166136261
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return HUES[(hash >>> 0) % HUES.length]
}

/** The inline style that carries a symbol's hue to its focus tint. */
export const hueStyle = (name: string) => `--np-h:${symbolHue(name)}`
