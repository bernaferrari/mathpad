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
  Upload,
  FileJson,
  Cloud,
} from "lucide-react";
import { DocumentSidebar } from "./document-sidebar";
import { saveDocument } from "@/app/actions/documents";
import {
  createEmptyLocalDocument,
  getActiveDocumentId,
  getLocalDocument,
  saveLocalDocument,
  titleFromHtml,
  type LocalDocument,
} from "@/lib/documents/local-store";
import {
  buildMathPadFile,
  downloadBlob,
  htmlToPlainText,
  parseMathPadFile,
  slugifyFilename,
  textToHtml,
} from "@/lib/documents/export-import";
import { syncDocuments } from "@/lib/documents/remote-sync";
import { WELCOME_HTML, WELCOME_TITLE } from "@/lib/documents/welcome";
import { OnboardingTutorial } from "@/components/onboarding-tutorial";
import { ShareCard } from "@/components/share-card";
import {
  CommandPalette,
  useCommandPalette,
} from "@/components/command-palette";
import { toast } from "sonner";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { KILLER_TEMPLATES } from "@/lib/documents/templates";

const DEFAULT_CONTENT = WELCOME_HTML;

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);

  const [presentationMode, setPresentationMode] = useState(false);
  const [fontSize, setFontSize] = useState(15);

  const [currentDocId, setCurrentDocId] = useState<string | undefined>(
    undefined,
  );
  const [docTitle, setDocTitle] = useState("Untitled");
  const [isHydrated, setIsHydrated] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [docsRefreshToken, setDocsRefreshToken] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePayload, setSharePayload] = useState({ expression: "", result: "" });
  const palette = useCommandPalette();
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Demo-first: keep Native unless user opens Advanced controls
  useEffect(() => {
    if (!showAdvanced && engine !== "native") setEngine("native")
  }, [showAdvanced, engine])

  useEffect(() => {
    if (presentationMode) setSidebarCollapsed(true)
  }, [presentationMode])
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Debounce timeout ref
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track hydration
  useEffect(() => {
    setIsHydrated(true);
  }, []);

  // Debounced autosave into local document library (400ms)
  const saveContent = useCallback(
    (content: string) => {
      if (typeof window === "undefined") return;
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        try {
          const saved = saveLocalDocument({
            id: currentDocId,
            content,
            title: titleFromHtml(content),
            engine,
          });
          setCurrentDocId(saved.id);
          setDocTitle(saved.title);
          setLastSavedAt(new Date(saved.lastModified));
          setSaveError(null);
          setDocsRefreshToken((n) => n + 1);
        } catch (e) {
          setSaveError(e instanceof Error ? e.message : "Autosave failed");
          toast.error("Autosave failed");
        }
      }, 400);
    },
    [currentDocId, engine],
  );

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

      const local = saveLocalDocument({
        id: currentDocId,
        content,
        title,
        engine,
      });
      setCurrentDocId(local.id);
      setDocTitle(local.title);
      setLastSavedAt(new Date(local.lastModified));
      setDocsRefreshToken((n) => n + 1);

      // Best-effort remote (Turso) when configured — ignore failures offline
      try {
        const result = await saveDocument(content, title, local.id);
        if (result.success) setCurrentDocId(result.id);
      } catch (remoteErr) {
        console.warn("Remote save skipped:", remoteErr);
      }
      setSaveError(null);
      toast.success("Saved");
    } catch (error) {
      console.error("Failed to save document:", error);
      setSaveError(error instanceof Error ? error.message : "Save failed");
      toast.error("Save failed");
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadDoc = (doc: LocalDocument) => {
    if (!editor) return;
    editor.commands.setContent(doc.content);
    setCurrentDocId(doc.id);
    setDocTitle(doc.title);
    setLastSavedAt(new Date(doc.lastModified));
    if (doc.engine) setEngine(doc.engine);
  };

  const handleNewDoc = () => {
    if (!editor) return;
    if (confirm("Create new document? Current note is already in the library if it was edited.")) {
      const doc = createEmptyLocalDocument();
      editor.commands.setContent(doc.content);
      setCurrentDocId(doc.id);
      setDocTitle(doc.title);
      setLastSavedAt(new Date(doc.lastModified));
      setDocsRefreshToken((n) => n + 1);
    }
  };

  const handleClear = () => {
    if (
      typeof window !== "undefined" &&
      confirm("Clear the editor? The library entry is kept until you delete it from Documents.")
    ) {
      editor?.commands.setContent("<p></p>");
    }
  };

  const handleExport = (format: "md" | "html" | "mathpad" = "md") => {
    if (!editor) return;
    const html = editor.getHTML();
    const plain = editor.getText();
    const base = slugifyFilename(docTitle);
    if (format === "html") {
      downloadBlob(`${base}.html`, new Blob([html], { type: "text/html" }));
      return;
    }
    if (format === "mathpad") {
      const file = buildMathPadFile({
        title: docTitle,
        contentHtml: html,
        contentText: plain,
        engine,
      });
      downloadBlob(
        `${base}.mathpad`,
        new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
      );
      return;
    }
    downloadBlob(`${base}.md`, new Blob([plain], { type: "text/markdown" }));
  };

  const handleImportFile = async (file: File) => {
    const raw = await file.text();
    const mathpad = parseMathPadFile(raw);
    let html: string;
    let title = file.name.replace(/\.[^.]+$/, "");
    let nextEngine = engine;
    if (mathpad) {
      html = mathpad.contentHtml;
      title = mathpad.title || title;
      if (mathpad.engine) nextEngine = mathpad.engine;
    } else if (file.name.endsWith(".html") || raw.trimStart().startsWith("<")) {
      html = raw;
    } else {
      html = textToHtml(raw);
    }
    if (mathpad?.engine) setEngine(mathpad.engine);
    const saved = saveLocalDocument({
      content: html,
      title,
      engine: nextEngine,
    });
    editor?.commands.setContent(html);
    setCurrentDocId(saved.id);
    setDocTitle(saved.title);
    setLastSavedAt(new Date(saved.lastModified));
    setDocsRefreshToken((n) => n + 1);
  };

  const handleCopyToClipboard = () => {
    if (!editor) return;
    const content = editor.getText();
    void navigator.clipboard.writeText(content).then(
      () => toast.success("Copied notebook text"),
      () => toast.error("Copy failed"),
    );
  };

  const handleShareSnippet = () => {
    if (!editor) return
    const { from, to } = editor.state.selection
    const selected = editor.state.doc.textBetween(from, to, "\n").trim()
    const text = selected || editor.getText().split("\n").find((l) => l.includes("=>")) || editor.getText().slice(0, 120)
    const lines = text.split("\n").filter(Boolean)
    const last = lines[lines.length - 1] || "MathPad"
    const parts = last.split("=>")
    setSharePayload({
      expression: (parts[0] || last).trim(),
      result: (parts[1] || "✓").trim() || "✓",
    })
    setShareOpen(true)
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



  const handleTitleCommit = () => {
    if (!editor || !currentDocId) return
    const content = editor.getHTML()
    const saved = saveLocalDocument({
      id: currentDocId,
      content,
      title: docTitle.trim() || "Untitled",
      engine,
    })
    setDocTitle(saved.title)
    setLastSavedAt(new Date(saved.lastModified))
    setDocsRefreshToken((n) => n + 1)
  }

  const handleSyncRemote = async () => {
    setIsSaving(true)
    try {
      const res = await syncDocuments()
      setDocsRefreshToken((n) => n + 1)
      if (res.error) {
        setSaveError(res.error)
        toast.error(res.error)
      } else {
        setSaveError(null)
        toast.success(`Synced · pulled ${res.pulled}, pushed ${res.pushed}`)
      }
      // reload active if still present
      if (currentDocId) {
        const { getLocalDocument } = await import("@/lib/documents/local-store")
        const doc = getLocalDocument(currentDocId)
        if (doc && editor) {
          editor.commands.setContent(doc.content)
          setDocTitle(doc.title)
        }
      }
    } finally {
      setIsSaving(false)
    }
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: true,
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
      handleKeyDown(view, event) {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          view.dispatch(view.state.tr.setMeta("calca-refresh", Date.now()))
          event.preventDefault()
          return true
        }
        return false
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


  // ?demo=1 — award take: load budget template once, keep chrome calm
  useEffect(() => {
    if (!isHydrated || !editor) return
    if (typeof window === "undefined") return
    const demo = new URLSearchParams(window.location.search).get("demo")
    if (demo !== "1" && demo !== "budget") return
    const key = "mathpad_demo_loaded"
    if (sessionStorage.getItem(key)) return
    const tpl = KILLER_TEMPLATES.find((x) => x.id === "monthly-budget")
    if (!tpl) return
    editor.commands.setContent(tpl.html)
    setDocTitle(tpl.name)
    setSidebarCollapsed(true)
    setShowAdvanced(false)
    setEngine("native")
    sessionStorage.setItem(key, "1")
  }, [isHydrated, editor])

  // Restore active library document after editor is ready
  useEffect(() => {
    if (!isHydrated || !editor) return;
    void import("@/lib/documents/remote-sync").then((m) =>
      m.pullRemoteIntoLocal().then(() => setDocsRefreshToken((n) => n + 1)),
    )
    const activeId = getActiveDocumentId();
    const active = activeId ? getLocalDocument(activeId) : undefined;
    if (active) {
      editor.commands.setContent(active.content);
      setCurrentDocId(active.id);
      setDocTitle(active.title);
      setLastSavedAt(new Date(active.lastModified));
      if (active.engine) setEngine(active.engine);
      return;
    }
    // First visit: seed library with welcome content
    const seeded = saveLocalDocument({
      content: DEFAULT_CONTENT,
      title: WELCOME_TITLE,
      engine: "native",
    });
    editor.commands.setContent(seeded.content);
    setCurrentDocId(seeded.id);
    setDocTitle(seeded.title);
    setLastSavedAt(new Date(seeded.lastModified));
    setDocsRefreshToken((n) => n + 1);
  }, [editor, isHydrated]);

  // Toggle dark mode on html element
  const toggleDarkMode = () => {
    setDarkMode(!darkMode);
    document.documentElement.classList.toggle("dark");
  };

  return (
    <div
      className={cn(
        "flex flex-col lg:flex-row gap-4 lg:gap-0 w-full max-w-7xl mx-auto",
        presentationMode && "presentation-mode",
        "mathpad-paper",
        showAdvanced && "show-advanced",
      )}
    >
      {/* Main Editor */}
      <div
        className={cn(
          "flex-1 flex flex-col rounded-2xl border border-border bg-card shadow-xl overflow-hidden transition-all",
          sidebarCollapsed ? "lg:mr-0" : "lg:mr-4",
          presentationMode && "shadow-2xl ring-1 ring-primary/10",
        )}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-border bg-muted/20 sm:px-4">
          <div className="flex items-center gap-2 shrink-0">
            <Sparkles className="h-5 w-5 text-primary" />
            <span className="font-semibold text-foreground tracking-tight">
              MathPad
            </span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono text-muted-foreground">
              =&gt;
            </kbd>
            <button
              type="button"
              onClick={palette.open}
              className="hidden md:inline text-[10px] text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded bg-muted/80 font-mono"
              title="Command palette"
            >
              ⌘K
            </button>
          </div>

          <input
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            onBlur={() => handleTitleCommit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur()
            }}
            className="h-8 min-w-0 flex-1 max-w-[200px] sm:max-w-[240px] truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-medium hover:border-border focus:border-primary focus:outline-none"
            title="Notebook title"
            aria-label="Notebook title"
          />
          {lastSavedAt && !saveError && (
            <span className="text-[10px] text-muted-foreground hidden md:inline shrink-0">
              Saved
            </span>
          )}
          {saveError && (
            <span
              className="text-[10px] text-destructive max-w-[100px] truncate"
              title={saveError}
            >
              Save error
            </span>
          )}

          <div className="flex items-center gap-0.5 ml-auto flex-wrap justify-end">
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
              {showAdvanced && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => void handleSyncRemote()}
                disabled={isSaving}
                title="Sync with remote (Turso) if configured"
              >
                <Cloud className="h-4 w-4" />
              </Button>
              )}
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
                className="h-8 w-8 text-muted-foreground hover:text-destructive hidden sm:inline-flex"
                onClick={handleClear}
                title="Clear Document"
                data-advanced-only
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => handleExport("md")}
                title="Export Markdown (.md)"
                data-advanced-only
              >
                <Download className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => handleExport("mathpad")}
                title="Export MathPad JSON (.mathpad)"
                data-advanced-only
              >
                <FileJson className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary hidden sm:inline-flex"
                onClick={() => handleExport("html")}
                title="Export HTML"
                data-advanced-only
              >
                <BookOpen className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => fileInputRef.current?.click()}
                title="Import .md / .html / .mathpad"
                data-advanced-only
              >
                <Upload className="h-4 w-4" />
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.txt,.html,.mathpad,application/json,text/markdown,text/html"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleImportFile(f)
                  e.target.value = ""
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={handleCopyToClipboard}
                title="Copy to Clipboard"
                data-advanced-only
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
                data-advanced-only
              >
                <CircleHelp className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => setShowOnboarding(true)}
                title="Show tutorial"
                data-advanced-only
              >
                <Sparkles className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={handleShareSnippet}
                title="Share snippet card"
              >
                <Share2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary md:hidden"
                onClick={palette.open}
                title="More actions (command palette)"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </div>


            {showAdvanced && (
              <>
                <div
                  className="hidden md:flex items-center gap-2"
                  title="Compute options"
                  data-advanced-panel
                >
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

                <div className="hidden md:flex items-center gap-2">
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

                <div className="hidden md:flex items-center gap-2">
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
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={showAdvanced ? "secondary" : "ghost"}
                  size="sm"
                  className="h-8 text-xs text-muted-foreground"
                  title="Advanced (engine, sync, extras)"
                >
                  Advanced
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Demo-first defaults stay simple</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? "Hide engine & sync controls" : "Show engine & sync controls"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void handleSyncRemote()}>
                  Sync remote (if configured)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Templates</DropdownMenuLabel>
                {KILLER_TEMPLATES.map((tpl) => (
                  <DropdownMenuItem
                    key={tpl.id}
                    onClick={() => {
                      editor?.commands.setContent(tpl.html)
                      setDocTitle(tpl.name)
                      toast.success(tpl.name)
                    }}
                  >
                    {tpl.name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={palette.open}>Command palette (⌘K)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowOnboarding(true)}>Tutorial</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={toggleDarkMode}
              title="Toggle theme"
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
                    refreshToken={docsRefreshToken}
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
      <OnboardingTutorial
        forceOpen={showOnboarding}
        onOpenChange={setShowOnboarding}
      />
      <ShareCard
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        expression={sharePayload.expression}
        result={sharePayload.result}
        variables={variables}
      />
      <CommandPalette
        isOpen={palette.isOpen}
        onClose={palette.close}
        onSave={() => void handleSaveToDB()}
        onNew={handleNewDoc}
        onExport={() => handleExport("md")}
        onCopy={handleCopyToClipboard}
        onClear={handleClear}
        onToggleTheme={toggleDarkMode}
        onInsertTemplate={(html) => {
          editor?.commands.setContent(html)
          toast.success("Template inserted")
        }}
        onShowOnboarding={() => setShowOnboarding(true)}
        onOpenHelp={() => {
          setSidebarTab("reference")
          setSidebarCollapsed(false)
        }}
        onOpenVariables={() => {
          setSidebarTab("variables")
          setSidebarCollapsed(false)
        }}
        onOpenGraphs={() => {
          setSidebarTab("graphs")
          setSidebarCollapsed(false)
        }}
        onOpenExamples={() => {
          setSidebarTab("templates")
          setSidebarCollapsed(false)
        }}
        isDarkMode={darkMode}
      />
    </div>
  );
}
