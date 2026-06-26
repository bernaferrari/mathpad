declare module "katex" {
  interface KatexRenderOptions {
    displayMode?: boolean;
    output?: "html" | "mathml" | "htmlAndMathml";
    throwOnError?: boolean;
    errorColor?: string;
    macros?: Record<string, string>;
    trust?: boolean | ((context: { command: string }) => boolean);
    strict?: boolean | string | ((context: { code: string }) => boolean | string);
    maxExpand?: number;
    maxSize?: number;
    maxSize?: number;
    fleqn?: boolean;
    leqno?: boolean;
  }

  function renderToString(
    tex: string,
    options?: KatexRenderOptions
  ): string;

  function render(tex: string, element: HTMLElement, options?: KatexRenderOptions): void;

  export = katex;
  export as namespace katex;
}
