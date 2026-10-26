import { MathEngine } from "../math-engine";

/** Plain-text entry point uses exactly the same notebook semantics as the editor. */
export function parseDocument(text: string) {
  const paragraphs = text.split("\n");
  const { doc } = new MathEngine().process({
    textContent: text,
    descendants(visit) {
      let pos = 0;
      for (const line of paragraphs) {
        visit({ type: { name: "paragraph" }, textContent: line }, pos);
        pos += line.length + 2;
      }
    },
  });
  return { variables: doc.variables, functions: doc.functions };
}

