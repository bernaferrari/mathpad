import { Extension, textInputRule } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { createRoot } from "react-dom/client";
import { InlineResult } from "@/components/inline-result";
import { InlineInput } from "@/components/inline-input";
import { SlashMenu } from "@/components/slash-menu";
import { GripVertical } from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { MathEngine } from "@/lib/math-engine";
import type { CustomFunctionDefinition } from "@/lib/calculator";

interface CalcaOptions {
  variables: Record<string, number | number[]>;
  functions: Record<string, CustomFunctionDefinition>;
  onVariableChange: (vars: Record<string, number | number[]>) => void;
  onFunctionChange: (funcs: Record<string, CustomFunctionDefinition>) => void;
  onGraphRequest: (expression: string) => void;
  onLogMessage: (message: string) => void;
  showSteps: boolean;
  normalizeToSI: boolean;
  engine: "native" | "starlark";
}

export const CalcaExtension = Extension.create<CalcaOptions>({
  name: "calca",

  addOptions() {
    return {
      variables: {},
      functions: {},
      onVariableChange: () => {},
      onFunctionChange: () => {},
      onGraphRequest: () => {},
      onLogMessage: () => {},
      showSteps: false,
      normalizeToSI: false,
      engine: "native",
    };
  },

  addStorage() {
    return {
      variables: {} as Record<string, number | number[]>,
      functions: {} as Record<string, CustomFunctionDefinition>,
      mathCache: null as import("@/lib/math-engine").MathEngineCache | null,
    };
  },

  addInputRules() {
    return [
      textInputRule({ find: /\bpi\b$/, replace: "π" }),
      textInputRule({ find: /\bsqrt\b$/, replace: "√" }),
      textInputRule({ find: /\binf\b$/, replace: "∞" }),
      textInputRule({ find: /\bsum\b$/, replace: "∑" }),
      textInputRule({ find: /->$/, replace: "→" }),
      textInputRule({ find: /\*$/, replace: "·" }),
      textInputRule({ find: />=$/, replace: "≥" }),
      textInputRule({ find: /<=$/, replace: "≤" }),
    ];
  },

  addProseMirrorPlugins() {
    const options = this.options;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const extension = this;

    return [
      new Plugin({
        key: new PluginKey("calca"),
        state: {
          init(_, { doc }) {
            return processDocument(doc, options, -1, extension.storage);
          },
          apply(tr, oldState, oldEditorState, newState) {
            // Skip full math pass on pure selection moves unless forced refresh.
            const forced = tr.getMeta("calca-refresh");
            if (!tr.docChanged && !forced) {
              return oldState;
            }
            // Fast path: reuse prior decorations when doc text unchanged (e.g. marks-only)
            if (
              !forced &&
              tr.docChanged &&
              oldEditorState.doc.textContent === newState.doc.textContent &&
              oldState?.decorations
            ) {
              return oldState;
            }
            const focusedPos = newState.selection.from;
            return processDocument(
              tr.doc,
              options,
              focusedPos,
              extension.storage,
            );
          },
        },
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              const target = event.target as HTMLElement;
              if (target.classList.contains("calca-scrubbable")) {
                event.preventDefault();
                const startX = event.clientX;
                const initialValue = Number.parseFloat(target.innerText);

                const textVal = target.innerText;
                const decimalMatch = textVal.match(/\.(\d+)/);
                const precision = decimalMatch ? decimalMatch[1].length : 0;

                const onMouseMove = (e: MouseEvent) => {
                  const delta = e.clientX - startX;
                  let step = Math.pow(10, -precision);
                  if (step > 1) step = 1;
                  if (precision === 0) {
                    step = 1;
                    if (
                      Math.abs(initialValue) < 10 &&
                      Math.abs(initialValue) > 0
                    )
                      step = 0.1;
                  }
                  if (e.shiftKey) step *= 10;
                  if (e.altKey) step *= 0.1;

                  const stepsMoved = Math.round(delta / 5);
                  const change = stepsMoved * step;
                  let newValue = initialValue + change;
                  const p = Math.max(precision, 2);
                  newValue = Number(newValue.toFixed(e.altKey ? p + 1 : p));

                  const formatted = String(newValue);
                  const pos = view.posAtDOM(target, 0);
                  if (pos === -1) return;

                  const tr = view.state.tr;
                  tr.insertText(formatted, pos, pos + target.innerText.length);
                  view.dispatch(tr);
                };

                const onMouseUp = () => {
                  window.removeEventListener("mousemove", onMouseMove);
                  window.removeEventListener("mouseup", onMouseUp);
                };

                window.addEventListener("mousemove", onMouseMove);
                window.addEventListener("mouseup", onMouseUp);
                return true;
              }
              return false;
            },
          },
          decorations(state) {
            return this.getState(state)?.decorations || DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

function processDocument(
  doc: any,
  options: CalcaOptions,
  focusedPos: number,
  storage?: any,
) {
  const decorations: Decoration[] = [];

  // 1. Math Evaluation
  const engine = new MathEngine({
    showSteps: options.showSteps,
    normalizeToSI: options.normalizeToSI,
    engine: options.engine,
  });

  const prevCache = storage?.mathCache ?? null;
  const { doc: processed, cache: nextCache } = engine.process(doc, prevCache);
  if (storage) storage.mathCache = nextCache;
  const { variables, functions, results, errors } = processed;

  // 2. Decorations & View Logic
  doc.descendants((node: any, pos: number) => {
    // Starlark fenced cells: result badge at end of block
    if (node.type.name === "codeBlock" || node.type.name === "code_block") {
      const lang = (node.attrs?.language || "").toLowerCase()
      if (lang === "starlark" || lang === "star" || lang === "bzl") {
        const end = pos + node.nodeSize - 1
        const result = results.get(pos)
        const error = errors.get(pos)
        if (result || error) {
          decorations.push(
            Decoration.widget(end, () => {
              const el = document.createElement("div")
              el.className = "starlark-cell-result text-xs mt-1 px-2 py-1 rounded border"
              el.textContent = error
                ? `Starlark: ${error}`
                : `Starlark => ${formatResultValue(result)}`
              if (error) el.classList.add("border-destructive", "text-destructive")
              else el.classList.add("border-primary/30", "text-primary")
              return el
            }),
          )
        }
      }
      return
    }

    if (node.type.name !== "paragraph") return;

    // DRAG HANDLE
    decorations.push(
      Decoration.widget(
        pos + 1,
        (view) => {
          const handle = document.createElement("div");
          handle.className =
            "absolute -left-8 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing p-1 text-muted-foreground/40 hover:text-muted-foreground transition-all flex items-center justify-center h-6 w-6 rounded hover:bg-muted";
          handle.setAttribute("draggable", "true");
          const root = createRoot(handle);
          root.render(<GripVertical className="h-3 w-3" />);
          return handle;
        },
        { side: -1 },
      ),
    );

    const fullText = node.textContent;
    const text = fullText.trim();

    // Quick skip for comments/empty
    if (!text || text.startsWith("//") || text.startsWith("#")) {
      if (text.startsWith("//") || text.startsWith("#")) {
        decorations.push(
          Decoration.inline(pos + 1, pos + 1 + fullText.length, {
            class: "text-muted-foreground/60 italic",
          }),
        );
      }
      return;
    }

    // SLASH MENU
    if (text === "/") {
      decorations.push(
        Decoration.widget(pos + 2, (view) => {
          const container = document.createElement("div");
          container.className =
            "absolute left-0 top-full mt-1 z-50 shadow-2xl animate-in fade-in zoom-in duration-150";
          const root = createRoot(container);
          root.render(
            <SlashMenu
              editor={(view as any).editor}
              range={{ from: pos + 1, to: pos + 2 }}
            />,
          );
          return container;
        }),
      );
    }

    // VISUAL MATH PREVIEW (When not focused)
    const isFocused = focusedPos >= pos && focusedPos <= pos + node.nodeSize;
    if (
      !isFocused &&
      text.length > 0 &&
      !text.includes("=>") &&
      !text.startsWith("//")
    ) {
      try {
        let tex = text
          .replace(/·/g, " \\cdot ")
          .replace(/\*/g, " \\times ")
          .replace(/pi/g, " \\pi ")
          .replace(/sqrt\(([^)]+)\)/g, " \\sqrt{$1} ");
        const html = katex.renderToString(tex, { throwOnError: false });
        decorations.push(
          Decoration.widget(
            pos + 1,
            () => {
              const span = document.createElement("span");
              span.className =
                "absolute inset-0 bg-background pointer-events-none z-10 flex items-center px-1";
              span.innerHTML = html;
              return span;
            },
            { side: 10 },
          ),
        );
      } catch {}
    }

    const arrowIndex = text.indexOf("=>");

    // Scrubber Logic for Numbers
    // We regex for numbers in assignments
    if (arrowIndex === -1 || true) {
      // Run on all lines really
      const assignmentPart =
        arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim();
      // Check for scrubber
      const m = assignmentPart.match(
        /^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(-?\d+\.?\d*)$/,
      );
      if (m) {
        const numberStr = m[3];
        const lastIndex = assignmentPart.lastIndexOf(numberStr);
        if (lastIndex !== -1) {
          decorations.push(
            Decoration.inline(
              pos + 1 + lastIndex,
              pos + 1 + lastIndex + numberStr.length,
              {
                class:
                  "calca-scrubbable cursor-ew-resize hover:bg-primary/10 hover:text-primary transition-colors rounded px-0.5 -mx-0.5",
                title: "Drag to scrub · Shift = 10× · Alt = finer",
              },
            ),
          );
        }
      }
    }

    // Inputs (Checkbox/Slider)
    // We need to find them again to place the widget
    const assignmentPart =
      arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim();
    const inputMatch = assignmentPart.match(
      /^([a-zA-Z_]\w*)\s*=\s*(checkbox|slider)\(([^)]*)\)$/,
    );
    if (inputMatch) {
      const [_, varName, inputType, argsStr] = inputMatch;
      const args = argsStr.split(",").map((s: string) => s.trim());
      const val = variables[varName];

      const startOfInput = assignmentPart.indexOf(inputType + "(");
      if (startOfInput !== -1) {
        decorations.push(
          Decoration.widget(
            pos + 1 + startOfInput,
            (view) => {
              const container = document.createElement("span");
              container.className = "inline-flex items-center align-middle";
              const root = createRoot(container);
              root.render(
                <InlineInput
                  type={inputType as any}
                  value={val}
                  args={args}
                  onChange={(newCode) => {
                    const tr = view.state.tr;
                    tr.insertText(
                      newCode,
                      pos + 1 + startOfInput,
                      pos + 1 + assignmentPart.length,
                    );
                    view.dispatch(tr);
                  }}
                />,
              );
              return container;
            },
            { side: -1 },
          ),
        );
        decorations.push(
          Decoration.inline(
            pos + 1 + startOfInput,
            pos + 1 + assignmentPart.length,
            {
              class: "opacity-0 pointer-events-none select-none",
              style: "font-size: 0; width: 0; display: inline-block;",
            },
          ),
        );
      }
    }

    // Results (=>)
    if (arrowIndex !== -1) {
      const expression = text.slice(0, arrowIndex).trim();
      const arrowPos = pos + 1 + fullText.indexOf("=>");

      const result = results.get(pos);
      const error = errors.get(pos);

      if (error) {
        decorations.push(
          Decoration.inline(arrowPos, arrowPos + 2, {
            class: "calca-arrow-error",
          }),
        );
        decorations.push(
          Decoration.widget(
            arrowPos + 2,
            () => {
              const span = document.createElement("span");
              span.className = "calca-error";
              span.textContent = error;
              return span;
            },
            { side: 1 },
          ),
        );
      } else if (result) {
        decorations.push(
          Decoration.inline(arrowPos, arrowPos + 2, { class: "calca-arrow" }),
        );
        decorations.push(
          Decoration.widget(
            arrowPos + 2,
            () => {
              const container = document.createElement("span");
              container.className =
                "inline-flex items-center align-middle ml-2";
              const root = createRoot(container);
              root.render(
                <InlineResult
                  result={result}
                  expression={expression}
                  onGraphRequest={() => options.onGraphRequest(expression)}
                />,
              );
              return container;
            },
            { side: 1 },
          ),
        );
      }
    }

    // 3. Syntax Highlighting
    const words = fullText.matchAll(/\b([a-zA-Z_]\w*)\b|[π∞∑√$€£]/g);
    for (const match of words) {
      const word = match[0];
      const wordStart = pos + 1 + match.index!;
      const wordEnd = wordStart + word.length;
      if (text.startsWith("//") || text.startsWith("#")) continue;
      if (match.index! >= arrowIndex && arrowIndex !== -1) continue;
      let cls = "";
      const lower = word.toLowerCase();
      if (variables[word] !== undefined) cls = "text-primary/80 font-semibold";
      else if (
        functions[lower] ||
        [
          "sin",
          "cos",
          "tan",
          "sqrt",
          "log",
          "plot",
          "map",
          "filter",
          "checkbox",
          "slider",
        ].includes(lower) ||
        word === "√"
      )
        cls = "text-chart-3 font-medium";
      else if (["pi", "e", "true", "false", "i", "π", "∞"].includes(lower))
        cls = "text-chart-4 font-bold";
      else if (["$", "€", "£"].includes(word))
        cls = "text-green-600 dark:text-green-400 font-bold";
      if (cls)
        decorations.push(Decoration.inline(wordStart, wordEnd, { class: cls }));
    }
  });

  const varsChanged =
    JSON.stringify(variables) !== JSON.stringify(options.variables);
  if (varsChanged) setTimeout(() => options.onVariableChange(variables), 0);
  const funcsChanged =
    JSON.stringify(functions) !== JSON.stringify(options.functions);
  if (funcsChanged) setTimeout(() => options.onFunctionChange(functions), 0);

  // Sync with storage
  if (storage) {
    storage.variables = variables;
    storage.functions = functions;
  }

  return { decorations: DecorationSet.create(doc, decorations) };
}

function formatResultValue(result: { value?: unknown } | undefined): string {
  if (!result) return ""
  const v = result.value
  if (v === null || v === undefined) return "null"
  if (typeof v === "object") {
    try {
      return JSON.stringify(v)
    } catch {
      return String(v)
    }
  }
  return String(v)
}
