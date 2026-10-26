/** Widget DOM can survive edits before it; resolve source positions when used. */
const positions = new WeakMap<Element, () => number | undefined>()

export function registerSourcePosition(element: Element, read: () => number | undefined) {
  positions.set(element, read)
}

export function sourcePosition(element: Element): number | undefined {
  return positions.get(element)?.()
}
