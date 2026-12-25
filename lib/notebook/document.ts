import { MathEngine } from "../math-engine"

/** Plain-text entry point uses exactly the same notebook semantics as the editor. */
export function processText(text: string, showSteps = false) {
  const paragraphs = text.split("\n")
  const positions: number[] = []
  const result = new MathEngine({ showSteps }).process({
    textContent: text,
    descendants(visit) {
      let pos = 0
      for (const line of paragraphs) {
        positions.push(pos)
        visit({ type: { name: "paragraph" }, textContent: line }, pos)
        pos += line.length + 2
      }
    },
  })
  return { ...result, positions, paragraphs }
}

export function parseDocument(text: string) {
  const { doc } = processText(text)
  return { variables: doc.variables, functions: doc.functions }
}
