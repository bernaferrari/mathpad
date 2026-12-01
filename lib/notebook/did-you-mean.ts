/**
 * "Did you mean speed?" — the closest known name to a typo.
 * Optimal string alignment distance (Levenshtein + adjacent swaps), so
 * `sepd` → `sped` → `speed` style slips are all caught.
 */

export function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 0; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[m][n]
}

/** The best candidate within a typo's reach, or null. Case slips count as close. */
export function closestName(name: string, candidates: Iterable<string>): string | null {
  // Short words need to be closer: "mass" is not a typo of "max".
  // One- and two-letter names are whole symbols, not misspellings: `s` was
  // never a typo of `v`. Only a case slip (`a` for `A`) counts there.
  const limit = name.length <= 2 ? 0.5 : name.length <= 4 ? 1 : name.length <= 7 ? 2 : 3
  let best: string | null = null
  let bestScore = Infinity
  for (const c of candidates) {
    if (c === name) return null // it exists — not a typo
    const caseOnly = c.toLowerCase() === name.toLowerCase()
    const dist = caseOnly ? 0.5 : editDistance(name.toLowerCase(), c.toLowerCase())
    // Prefer same first letter on ties; most typos aren't at the start.
    const score = dist + (c[0]?.toLowerCase() === name[0]?.toLowerCase() ? 0 : 0.25)
    if (dist <= limit && score < bestScore) {
      best = c
      bestScore = score
    }
  }
  return best
}
