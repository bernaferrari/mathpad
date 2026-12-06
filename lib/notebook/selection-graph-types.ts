/**
 * Graph-on-selection: what the editor sends and gets back. Zero runtime
 * imports of the engine, so the editor bundle stays light; the sampling
 * itself runs in the math worker (selection-graph.ts).
 */

export interface SelectionGraphRequest {
  kind: "selection"
  /** The whole notebook (delocalized): the scope comes from the lines above. */
  source: string
  /** 0-based line the selection sits on. */
  line: number
  expression: string
  /** Parameters of the function this line defines: always free, never their outer values. */
  params?: string[]
  /** The input the reader picked among several; the first candidate otherwise. */
  variable?: string
}

export interface SelectionGraph {
  expression: string
  /** The input on the horizontal axis. */
  variable: string
  /** Inputs the reader can switch between (one when the input is free). */
  candidates: string[]
  /** True when the input has no value yet (`x` in `x^2 − 4`). */
  free: boolean
  min: number
  max: number
  /** Evenly spaced from min to max; null where the expression is undefined. */
  points: (number | null)[]
  /** The notebook's own value of the input and the answer there. */
  current: { x: number; y: number } | null
  xUnit?: string
  yUnit?: string
}

const MAX_SELECTION = 240
const FN_DEF = /^\s*[A-Za-z_Ͱ-Ͽ][\wͰ-Ͽ]*\s*\(\s*([^()=]*)\)\s*=(?![=>])/
const ASSIGN = /^\s*[A-Za-z_Ͱ-Ͽ][\wͰ-Ͽ]*\s*=(?![=>])/

/** Brackets close in order: `(a+b` or `a)/(b` is half an expression. */
function balanced(text: string): boolean {
  const stack: string[] = []
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" }
  for (const ch of text) {
    if (ch === "(" || ch === "[" || ch === "{") stack.push(ch)
    else if (ch in pairs && stack.pop() !== pairs[ch]) return false
  }
  return stack.length === 0
}

/**
 * The expression a selection on one line stands for, or null when it isn't
 * one: the answer after `=>`, a trailing comment and the `name =` in front
 * are trimmed, so selecting a whole line `T = 2π sqrt(L/g) => 4.01 s` graphs
 * `2π sqrt(L/g)`. `from`/`to` are offsets into the line's text.
 */
export function selectionExpression(
  lineText: string,
  from: number,
  to: number,
): { expression: string; params?: string[] } | null {
  if (to <= from || to - from > MAX_SELECTION) return null
  let start = Math.max(0, from)
  let end = Math.min(lineText.length, to)
  const arrow = lineText.indexOf("=>")
  if (arrow >= 0 && arrow < end) end = arrow
  const comment = lineText.indexOf("//")
  if (comment >= 0 && comment < end) end = comment
  const fn = lineText.match(FN_DEF)
  const head = fn ?? lineText.match(ASSIGN)
  if (head && start < head[0].length) start = head[0].length
  if (end <= start) return null
  const raw = lineText.slice(start, end)
  const lead = raw.length - raw.trimStart().length
  const expression = raw.trim()
  // Half a name (`sqr` of `sqrt`) is a different name altogether.
  const word = /[\wͰ-Ͽ.]/
  const a = start + lead
  const b = a + expression.length
  if (
    (a > 0 && word.test(lineText[a - 1]) && word.test(lineText[a])) ||
    (b < lineText.length && word.test(lineText[b - 1]) && word.test(lineText[b]))
  )
    return null
  if (!expression || /[=<>\n]/.test(expression) || !balanced(expression)) return null
  // Reject top-level semicolons (statement separators), while allowing `;`
  // inside parentheses/brackets for comma-decimal locales like `max(x; 5)`.
  let semiDepth = 0
  for (const ch of expression) {
    if ("([{".includes(ch)) semiDepth++
    else if (")]}".includes(ch)) semiDepth--
    else if (ch === ";" && semiDepth === 0) return null
  }
  // A name or a number alone has no shape to show.
  if (!/[A-Za-z_Ͱ-Ͽ]/.test(expression) || /^[A-Za-z_Ͱ-Ͽ][\wͰ-Ͽ]*$/.test(expression)) return null
  const params = fn
    ? fn[1]
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)
    : undefined
  return params?.length ? { expression, params } : { expression }
}
