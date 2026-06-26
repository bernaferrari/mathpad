"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { Markdown } from "tiptap-markdown";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { CalcaExtension } from "./calca-extension";
import { SlashCommands } from "./slash-command";
import { SuggestionExtension } from "./suggestion-extension";
import type { CustomFunctionDefinition } from "@/lib/calculator";
import { VariablePanel } from "./variable-panel";
import { GraphPanel } from "./graph-panel";
import { TemplatesPanel } from "./templates-panel";
import { ReferencePanel } from "./reference-panel";
import { useState, useCallback, useEffect, useRef } from "react";
import {
  Sun,
  Moon,
  BookOpen,
  LayoutTemplate,
  ChevronRight,
  Variable,
  TrendingUp,
  Sparkles,
  Trash2,
  Download,
  Settings,
  CircleHelp,
  ClipboardCopy,
  FolderOpen,
  Save,
} from "lucide-react";
import { DocumentSidebar } from "./document-sidebar";
import { saveDocument } from "@/app/actions/documents";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  ensureStarlark,
  type MathEngineKind,
} from "@/lib/starlark/engine";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_CONTENT = `<p><strong>Welcome to MathPad!</strong> The reactive workspace for 2026.</p>
<p></p>
<p>// 1. It's a Calculator</p>
<p>ticket_price = 12.50$</p>
<p>qty = 4</p>
<p>total = ticket_price * qty =></p>
<p></p>
<p>// 2. It's a Spreadsheet (without the grid)</p>
<p>expenses = [</p>
<p>  { item: "Coffee", cost: 4.50, count: 5 },</p>
<p>  { item: "Bagel", cost: 3.00, count: 2 }</p>
<p>]</p>
<p>weekly_cost = sum(expenses.cost * expenses.count) =></p>
<p></p>
<p>// 3. It's a Laboratory</p>
<p>f(x) = sin(x) * x</p>
<p>plot(f) =></p>
<p></p>
<p>// Try it yourself below!</p>
<p></p>`;

export function CalcaEditor() {
  const [variables, setVariables] = useState<Record<string, number | number[]>>(
    {},
  );
  const [functions, setFunctions] = useState<
    Record<string, CustomFunctionDefinition>
  >({});
  const [graphExpressions, setGraphExpressions] = useState<string[]>([]);
  const [darkMode, setDarkMode] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [normalizeToSI, setNormalizeToSI] = useState(false);
  const [engine, setEngine] = useState<MathEngineKind>("native");
  const [starlarkStatus, setStarlarkStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [sidebarTab, setSidebarTab] = useState("variables");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [presentationMode, setPresentationMode] = useState(false);
  const [fontSize, setFontSize] = useState(15);

  const [currentDocId, setCurrentDocId] = useState<string | undefined>(
    undefined,
  );
  const [docTitle, setDocTitle] = useState("Untitled");
  const [isHydrated, setIsHydrated] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  // Debounce timeout ref
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track hydration
  useEffect(() => {
    setIsHydrated(true);
  }, []);

  // Debounced save to localStorage (300ms)
  const saveContent = useCallback((content: string) => {
    if (typeof window === "undefined") return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      localStorage.setItem("mathpad_content", content);
    }, 300);
  }, []);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  const handleSaveToDB = async () => {
    if (!editor || isSaving) return;
    setIsSaving(true);

    try {
      const content = editor.getHTML();
      // Simple title extraction: first line or "Untitled"
      const text = editor.getText();
      const titleCandidates = text.split("\n").filter((l) => l.trim().length > 0);
      const title =
        titleCandidates.length > 0
          ? titleCandidates[0].substring(0, 20)
          : "Untitled";

      const result = await saveDocument(content, title, currentDocId);
      if (result.success) {
        setCurrentDocId(result.id);
        setLastSavedAt(new Date());
      }
    } catch (error) {
      console.error("Failed to save document:", error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadDoc = (doc: any) => {
    if (!editor) return;
    editor.commands.setContent(doc.content);
    setCurrentDocId(doc.id);
    setDocTitle(doc.title);
    setLastSavedAt(new Date(doc.lastModified));
  };

  const handleNewDoc = () => {
    if (!editor) return;
    if (confirm("Create new document? Unsaved changes will be lost.")) {
      editor.commands.setContent("");
      setCurrentDocId(undefined);
      setDocTitle("Untitled");
      setLastSavedAt(null);
    }
  };

  const handleClear = () => {
    if (
      typeof window !== "undefined" &&
      confirm("Are you sure you want to clear the entire document?")
    ) {
      editor?.commands.setContent("<p></p>");
      localStorage.removeItem("mathpad_content");
    }
  };

  const handleExport = () => {
    if (!editor) return;
    const content = editor.getText();
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mathpad-report.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyToClipboard = () => {
    if (!editor) return;
    const content = editor.getText();
    navigator.clipboard.writeText(content);
  };

  const handleVariableChange = useCallback(
    (vars: Record<string, number | number[]>) => {
      setVariables(vars);
    },
    [],
  );

  const handleFunctionChange = useCallback(
    (funcs: Record<string, CustomFunctionDefinition>) => {
      setFunctions(funcs);
    },
    [],
  );

  const handleGraphRequest = useCallback((expr: string) => {
    setGraphExpressions((prev) => {
      if (prev.includes(expr)) return prev;
      return [...prev, expr];
    });
    setSidebarTab("graphs");
    setSidebarCollapsed(false);
  }, []);

  const handleInsertTemplate = useCallback((template: string) => {
    if (editor) {
      editor.commands.setContent(template);
    }
  }, []);


  useEffect(() => {
    if (engine !== "starlark") return
    let cancelled = false
    setStarlarkStatus("loading")
    ensureStarlark()
      .then(() => {
        if (!cancelled) setStarlarkStatus("ready")
      })
      .catch(() => {
        if (!cancelled) setStarlarkStatus("error")
      })
    return () => {
      cancelled = true
    }
  }, [engine])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
      }),
      Image.configure({
        allowBase64: true,
        inline: true,
      }),
      CalcaExtension.configure({
        variables,
        functions,
        onVariableChange: handleVariableChange,
        onFunctionChange: handleFunctionChange,
        onGraphRequest: handleGraphRequest,
        onLogMessage: () => {},
        showSteps,
        normalizeToSI,
        engine,
      }),
      SuggestionExtension.configure({
        suggestion: {
          items: ({ query, editor }) => {
            const storage = editor.storage as {
              calca?: {
                variables?: Record<string, unknown>;
                functions?: Record<string, { params: string[] }>;
              };
            };
            const varsMap = storage.calca?.variables || {};
            const funcsMap = storage.calca?.functions || {};

            const vars = Object.keys(varsMap).map((k) => ({
              name: k,
              type: Array.isArray(varsMap[k])
                ? "array"
                : typeof varsMap[k] === "object"
                  ? "object"
                  : typeof varsMap[k],
              description: String(varsMap[k]).slice(0, 30),
            }));

            const funcs = Object.keys(funcsMap).map((k) => ({
              name: k,
              type: "function",
              description: funcsMap[k].params.join(", "),
            }));

            const builtins = [
              "sum",
              "mean",
              "median",
              "stdev",
              "var",
              "cov",
              "correl",
              "linreg",
              "sin",
              "cos",
              "tan",
              "sqrt",
              "log",
              "exp",
              "abs",
              "int",
              "pi",
              "e",
              "dataframe",
              "read_csv",
              "plot",
              "map",
              "filter",
            ].map((k) => ({
              name: k,
              type: "function",
              description: "Built-in",
            }));

            const all = [...vars, ...funcs, ...builtins];
            return all
              .filter((item) =>
                item.name.toLowerCase().startsWith(query.toLowerCase()),
              )
              .slice(0, 10);
          },
        },
      }),
    ],
    content: DEFAULT_CONTENT,
    onUpdate({ editor }) {
      saveContent(editor.getHTML());
    },
    editorProps: {
      attributes: {
        class:
          "calca-editor focus:outline-none min-h-[600px] p-8 font-mono leading-8",
        style: `font-size: ${fontSize}px`,
      },
    },
  });


  // Push live options into Calca extension (useEditor only mounts once)
  useEffect(() => {
    if (!editor) return
    const ext = editor.extensionManager.extensions.find((e) => e.name === "calca")
    if (!ext) return
    ext.options.showSteps = showSteps
    ext.options.normalizeToSI = normalizeToSI
    ext.options.engine = engine
    ext.options.variables = variables
    ext.options.functions = functions
    // Re-run plugins / decorations
    editor.view.dispatch(editor.state.tr.setMeta("calca-refresh", Date.now()))
  }, [editor, showSteps, normalizeToSI, engine, starlarkStatus, variables, functions])

  // Load saved content after editor is ready and hydrated
  useEffect(() => {
    if (!isHydrated || !editor) return;
    const saved = localStorage.getItem("mathpad_content");
    if (saved && saved !== DEFAULT_CONTENT) {
      editor.commands.setContent(saved);
    }
  }, [editor, isHydrated, engine, starlarkStatus]);

  // Toggle dark mode on html element
  const toggleDarkMode = () => {
    setDarkMode(!darkMode);
    document.documentElement.classList.toggle("dark");
  };

  return (
    <div className="flex flex-col lg:flex-row gap-4 lg:gap-0 w-full max-w-7xl mx-auto">
      {/* Main Editor */}
      <div
        className={cn(
          "flex-1 flex flex-col rounded-2xl border border-border bg-card shadow-xl overflow-hidden transition-all",
          sidebarCollapsed ? "lg:mr-0" : "lg:mr-4",
        )}
      >
        {/* Toolbar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/20">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <span className="font-semibold text-foreground">MathPad</span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground">
              <kbd className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono">
                =&gt;
              </kbd>
              <span>to evaluate</span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1 border-r border-border/50 pr-4 mr-4">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={handleSaveToDB}
                disabled={isSaving}
                title={currentDocId ? "Save Changes" : "Save as New"}
              >
                <Save className={cn("h-4 w-4", isSaving && "animate-pulse")} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-8 w-8",
                  presentationMode
                    ? "text-primary bg-primary/10"
                    : "text-muted-foreground",
                )}
                onClick={() => setPresentationMode(!presentationMode)}
                title="Presentation Mode"
              >
                <LayoutTemplate className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                onClick={handleClear}
                title="Clear Document"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={handleExport}
                title="Export as Markdown"
              >
                <Download className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={handleCopyToClipboard}
                title="Copy to Clipboard"
              >
                <ClipboardCopy className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => {
                  setSidebarTab("reference");
                  setSidebarCollapsed(false);
                }}
                title="Help & Reference"
              >
                <CircleHelp className="h-4 w-4" />
              </Button>
            </div>


            <div className="flex items-center gap-2">
              <Label
                htmlFor="engine"
                className="text-xs text-muted-foreground"
              >
                Engine
              </Label>
              <Select
                value={engine}
                onValueChange={(v) => setEngine(v as MathEngineKind)}
              >
                <SelectTrigger id="engine" className="h-8 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="native">Native (Calca)</SelectItem>
                  <SelectItem value="starlark">Starlark (WASM)</SelectItem>
                </SelectContent>
              </Select>
              {engine === "starlark" && (
                <span className="text-[10px] text-muted-foreground">
                  {starlarkStatus === "loading" && "loading…"}
                  {starlarkStatus === "ready" && "ready"}
                  {starlarkStatus === "error" && "failed"}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Switch
                id="si"
                checked={normalizeToSI}
                onCheckedChange={setNormalizeToSI}
                className="scale-75"
              />
              <Label
                htmlFor="si"
                className="text-xs text-muted-foreground cursor-pointer"
              >
                SI
              </Label>
            </div>

            <div className="flex items-center gap-2">
              <Switch
                id="steps"
                checked={showSteps}
                onCheckedChange={setShowSteps}
                className="scale-75"
              />
              <Label
                htmlFor="steps"
                className="text-xs text-muted-foreground cursor-pointer"
              >
                Steps
              </Label>
            </div>

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={toggleDarkMode}
            >
              {darkMode ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        {/* Editor Content */}
        <div
          className={cn(
            "flex-1 overflow-auto",
            presentationMode && "presentation-mode",
          )}
        >
          <EditorContent editor={editor} />
        </div>

        {/* Status Bar */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-border/50 bg-muted/20 text-xs text-muted-foreground">
          <div className="flex items-center gap-4">
            <span>{Object.keys(variables).length} variables</span>
            <span>{graphExpressions.length} graphs</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline">
              Made for students worldwide
            </span>
            <span className="text-primary">♥</span>
          </div>
        </div>
      </div>

      {/* Collapsible Sidebar */}
      <div
        className={cn(
          "flex flex-col transition-all duration-300",
          sidebarCollapsed ? "w-10" : "w-full lg:w-80",
        )}
      >
        {/* Collapse Toggle */}
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "hidden lg:flex self-start h-8 w-8 mb-2 transition-transform",
            sidebarCollapsed && "rotate-180",
          )}
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>

        {!sidebarCollapsed && (
          <div className="flex-1 rounded-2xl border border-border/50 bg-card shadow-lg overflow-hidden">
            <Tabs
              value={sidebarTab}
              onValueChange={setSidebarTab}
              className="h-full flex flex-col"
            >
              <TabsList className="w-full justify-start rounded-none border-b bg-muted/30 p-1 gap-1">
                <TabsTrigger
                  value="documents"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Docs</span>
                </TabsTrigger>
                <TabsTrigger
                  value="variables"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <Variable className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Vars</span>
                </TabsTrigger>
                <TabsTrigger
                  value="graphs"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Graphs</span>
                  {graphExpressions.length > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-primary/20 text-primary">
                      {graphExpressions.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger
                  value="templates"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Examples</span>
                </TabsTrigger>
                <TabsTrigger
                  value="reference"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ref</span>
                </TabsTrigger>
                <TabsTrigger
                  value="env"
                  className="text-xs gap-1.5 data-[state=active]:bg-background"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Env</span>
                </TabsTrigger>
              </TabsList>

              <div className="flex-1 overflow-auto">
                <TabsContent value="documents" className="m-0 h-full">
                  <DocumentSidebar
                    currentId={currentDocId}
                    onLoad={handleLoadDoc}
                    onNew={handleNewDoc}
                    className="h-full border-none"
                  />
                </TabsContent>
                <TabsContent value="variables" className="m-0 h-full">
                  <VariablePanel variables={variables} />
                </TabsContent>
                <TabsContent value="graphs" className="m-0 h-full">
                  <GraphPanel
                    expressions={graphExpressions}
                    variables={variables}
                    functions={functions}
                    onClose={(expr) =>
                      setGraphExpressions((prev) =>
                        prev.filter((e) => e !== expr),
                      )
                    }
                  />
                </TabsContent>
                <TabsContent value="templates" className="m-0 h-full">
                  <TemplatesPanel onInsert={handleInsertTemplate} />
                </TabsContent>
                <TabsContent value="reference" className="m-0 h-full">
                  <ReferencePanel />
                </TabsContent>
                <TabsContent value="env" className="m-0 h-full p-4 space-y-6">
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Appearance
                    </h3>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs">
                          Font Size ({fontSize}px)
                        </Label>
                      </div>
                      <Slider
                        value={[fontSize]}
                        min={12}
                        max={24}
                        step={1}
                        onValueChange={(val) => setFontSize(val[0])}
                        className="py-2"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Custom Library
                    </h3>
                    <p className="text-[10px] text-muted-foreground">
                      Register units and constants that persist across this
                      session.
                    </p>
                    <div className="space-y-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full justify-start text-[10px]"
                        onClick={() =>
                          editor?.commands.insertContent(
                            "unit(hp, 745.7, 'power')\n",
                          )
                        }
                      >
                        + Add HP Unit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full justify-start text-[10px]"
                        onClick={() =>
                          editor?.commands.insertContent(
                            "const(light_year, 9.461e15)\n",
                          )
                        }
                      >
                        + Add Light Year
                      </Button>
                    </div>
                  </div>
                </TabsContent>
              </div>
            </Tabs>
          </div>
        )}
      </div>
    </div>
  );
}
