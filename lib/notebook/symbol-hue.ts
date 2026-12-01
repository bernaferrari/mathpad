/**
 * Every named quantity keeps one colour wherever it appears — its definition,
 * each use, prose interpolations and the Values panel — so a reader can follow
 * `v` through a page at a glance. Hues come from a curated set that stays
 * legible as chip tints in both themes; the name alone picks one, so the
 * colour never changes between sessions or devices.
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

/** The inline style that carries a symbol's hue to its chip. */
export const hueStyle = (name: string) => `--np-h:${symbolHue(name)}`
