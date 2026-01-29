import {
  evaluateExpression,
  log,
  parseExpressionAssignment,
  parseFunctionDefinition,
  parseFunctionHeader,
  parseVariableAssignment,
} from "@/lib/calculator";
import type { CustomFunctionDefinition } from "@/lib/calculator";
import { Extension, textInputRule } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { createRoot } from "react-dom/client";
import { InlineResult } from "@/components/inline-result";
import { InlineInput } from "@/components/inline-input";
import { SlashMenu } from "@/components/slash-menu";
import { GripVertical } from "lucide-react";
// @ts-ignore
import katex from "katex";
import "katex/dist/katex.min.css";

interface CalcaOptions {
  variables: Record<string, number | number[]>;
  functions: Record<string, CustomFunctionDefinition>;
  onVariableChange: (vars: Record<string, number | number[]>) => void;
  onFunctionChange: (funcs: Record<string, CustomFunctionDefinition>) => void;
  onGraphRequest: (expression: string) => void;
  onLogMessage: (message: string) => void;
  showSteps: boolean;
  normalizeToSI: boolean;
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
    };
  },

  addStorage() {
    return {
      variables: {} as Record<string, number | number[]>,
      functions: {} as Record<string, CustomFunctionDefinition>,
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

function applyOperator(prev: any, next: any, op: string): any {
  if (op === "=" || op === ":") return next;
  const p = typeof prev === "number" ? prev : 0;
  const n = typeof next === "number" ? next : 0;
  switch (op) {
    case "+=":
      return p + n;
    case "-=":
      return p - n;
    case "*=":
      return p * n;
    case "/=":
      return n === 0 ? p : p / n;
    default:
      return next;
  }
}

function processDocument(
  doc: any,
  options: CalcaOptions,
  focusedPos: number,
  storage?: any,
) {
  const decorations: Decoration[] = [];
  const runningVariables: Record<string, number | number[]> = {};
  const allFunctions: Record<string, CustomFunctionDefinition> =
    Object.create(null);
  const functionLines = new Set<number>();

  interface CurFunc {
    name: string;
    params: string[];
    bodyLines: string[];
  }
  // Pass 1: Hoisting
  let currentFunction: CurFunc | null = null;
  doc.descendants((node: any, pos: number) => {
    if (node.type.name !== "paragraph") return;
    const text = node.textContent.trim();
    if (currentFunction) {
      functionLines.add(pos);
      if (text.toLowerCase() === "end") {
        const body = currentFunction.bodyLines.join(" ").trim();
        if (body)
          allFunctions[currentFunction.name.toLowerCase()] = {
            name: currentFunction.name,
            params: currentFunction.params,
            body,
          };
        currentFunction = null;
      } else if (text && !text.startsWith("//") && !text.startsWith("#")) {
        currentFunction.bodyLines.push(text);
      }
      return;
    }
    if (!text || text.startsWith("//") || text.startsWith("#")) return;
    const singleLine = parseFunctionDefinition(text);
    if (singleLine) {
      allFunctions[singleLine.name.toLowerCase()] = singleLine;
      functionLines.add(pos);
      return;
    }
    const header = parseFunctionHeader(text);
    if (header) {
      currentFunction = {
        name: header.name,
        params: header.params,
        bodyLines: [],
      };
      functionLines.add(pos);
    }
  });
  if (currentFunction) {
    // @ts-ignore
    const body = currentFunction.bodyLines.join(" ").trim();
    // @ts-ignore
    if (body)
      allFunctions[currentFunction.name.toLowerCase()] = {
        name: currentFunction.name,
        params: currentFunction.params,
        body,
      };
  }

  // Pass 2: Linear
  doc.descendants((node: any, pos: number) => {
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

    if (functionLines.has(pos)) return;
    const fullText = node.textContent;
    const text = fullText.trim();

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

    if (text.startsWith("//") || text.startsWith("#")) {
      decorations.push(
        Decoration.inline(pos + 1, pos + 1 + fullText.length, {
          class: "text-muted-foreground/60 italic",
        }),
      );
      return;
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
    const assignmentPart =
      arrowIndex === -1 ? text : text.slice(0, arrowIndex).trim();

    // Inputs
    const inputMatch = assignmentPart.match(
      /^([a-zA-Z_]\w*)\s*=\s*(checkbox|slider)\(([^)]*)\)$/,
    );
    if (inputMatch) {
      const [_, varName, inputType, argsStr] = inputMatch;
      const args = argsStr.split(",").map((s: string) => s.trim());
      const result = evaluateExpression(
        assignmentPart,
        runningVariables,
        false,
        allFunctions,
      );
      runningVariables[varName] = result.value;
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
                  value={result.value}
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
    } else {
      const varAssignment = parseVariableAssignment(assignmentPart);
      if (varAssignment) {
        const prevValue = runningVariables[varAssignment.name];
        const newValue = applyOperator(
          prevValue,
          varAssignment.value,
          varAssignment.operator,
        );
        runningVariables[varAssignment.name] = newValue;
        if (typeof varAssignment.value === "number") {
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
                  },
                ),
              );
            }
          }
        }
      } else {
        const exprAssignment = parseExpressionAssignment(
          assignmentPart,
          runningVariables,
          allFunctions,
        );
        if (exprAssignment) {
          const prevValue = runningVariables[exprAssignment.name];
          const newValue = applyOperator(
            prevValue,
            exprAssignment.value,
            exprAssignment.operator,
          );
          runningVariables[exprAssignment.name] = newValue;
        }
      }
    }

    // Eval
    if (arrowIndex !== -1) {
      const expression = text.slice(0, arrowIndex).trim();
      const arrowPos = pos + 1 + fullText.indexOf("=>");
      try {
        let evalExpr = expression;
        const assignMatch = expression.match(
          /^([a-zA-Z_]\w*)\s*([=:]|\+=|-=|\*=|\/=)\s*(.+)$/,
        );
        if (assignMatch) evalExpr = assignMatch[1];
        const result = evaluateExpression(
          evalExpr,
          runningVariables,
          options.showSteps,
          allFunctions,
        );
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
      } catch (error) {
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
              span.textContent =
                error instanceof Error ? error.message : "Invalid";
              return span;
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
      if (runningVariables[word] !== undefined)
        cls = "text-primary/80 font-semibold";
      else if (
        allFunctions[lower] ||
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
    JSON.stringify(runningVariables) !== JSON.stringify(options.variables);
  if (varsChanged)
    setTimeout(() => options.onVariableChange(runningVariables), 0);
  const funcsChanged =
    JSON.stringify(allFunctions) !== JSON.stringify(options.functions);
  if (funcsChanged) setTimeout(() => options.onFunctionChange(allFunctions), 0);

  // Sync with storage
  if (storage) {
    storage.variables = runningVariables;
    storage.functions = allFunctions;
  }

  return { decorations: DecorationSet.create(doc, decorations) };
}
