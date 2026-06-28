"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Calculator,
  FileText,
  Save,
  Download,
  Trash2,
  Settings,
  HelpCircle,
  Moon,
  Sun,
  LayoutTemplate,
  FolderOpen,
  Copy,
  Share2,
  Keyboard,
  Sparkles,
  BarChart3,
  TrendingUp,
  Variable,
  BookOpen,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { KILLER_TEMPLATES } from "@/lib/documents/templates";

export interface Command {
  id: string;
  name: string;
  description?: string;
  icon: React.ReactNode;
  shortcut?: string;
  category: "actions" | "templates" | "help" | "navigation";
  action: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  onNew: () => void;
  onExport: () => void;
  onCopy: () => void;
  onClear: () => void;
  onToggleTheme: () => void;
  onInsertTemplate: (template: string) => void;
  onShowOnboarding: () => void;
  onOpenHelp: () => void;
  onOpenVariables: () => void;
  onOpenGraphs: () => void;
  onOpenExamples: () => void;
  isDarkMode: boolean;
}

const TEMPLATES = [
  ...KILLER_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    icon: <FileText className="h-4 w-4" />,
    template: t.html,
  })),
  {
    id: "template-homework",
    name: "Homework Template",
    description: "Problem set with step-by-step solutions",
    icon: <FileText className="h-4 w-4" />,
    template: `<p><strong>Homework - [Subject]</strong></p>
<p></p>
<p>// Problem 1</p>
<p>Given:</p>
<p>Find:</p>
<p>Solution:</p>
<p></p>
<p>// Problem 2</p>
<p>Given:</p>
<p>Find:</p>
<p>Solution:</p>`,
  },
  {
    id: "template-budget",
    name: "Budget Calculator",
    description: "Monthly budget with expenses",
    icon: <Calculator className="h-4 w-4" />,
    template: `<p><strong>Monthly Budget</strong></p>
<p></p>
<p>// Income</p>
<p>salary = 5000</p>
<p>other_income = 500</p>
<p>total_income = salary + other_income</p>
<p>total_income =></p>
<p></p>
<p>// Expenses</p>
<p>rent = 1500</p>
<p>utilities = 200</p>
<p>groceries = 400</p>
<p>transport = 150</p>
<p>entertainment = 200</p>
<p>savings = 500</p>
<p></p>
<p>total_expenses = rent + utilities + groceries + transport + entertainment</p>
<p>total_expenses =></p>
<p></p>
<p>remaining = total_income - total_expenses - savings</p>
<p>remaining =></p>`,
  },
  {
    id: "template-physics",
    name: "Physics Lab",
    description: "Physics calculations and formulas",
    icon: <TrendingUp className="h-4 w-4" />,
    template: `<p><strong>Physics Lab Report</strong></p>
<p></p>
<p>// Constants</p>
<p>g = 9.81</p>
<p></p>
<p>// Projectile Motion</p>
<p>v0 = 20</p>
<p>angle = 45</p>
<p>theta = angle * pi / 180</p>
<p></p>
<p>vx = v0 * cos(theta)</p>
<p>vy = v0 * sin(theta)</p>
<p></p>
<p>max_height = vy^2 / (2 * g)</p>
<p>max_height =></p>
<p></p>
<p>range_val = v0^2 * sin(2 * theta) / g</p>
<p>range_val =></p>
<p></p>
<p>time_of_flight = 2 * vy / g</p>
<p>time_of_flight =></p>`,
  },
  {
    id: "template-statistics",
    name: "Statistics Analysis",
    description: "Data analysis with stats",
    icon: <BarChart3 className="h-4 w-4" />,
    template: `<p><strong>Statistical Analysis</strong></p>
<p></p>
<p>// Dataset</p>
<p>data = [23, 45, 67, 32, 54, 78, 41, 56, 38, 62]</p>
<p></p>
<p>// Central Tendency</p>
<p>mean_val = mean(data)</p>
<p>mean_val =></p>
<p>median_val = median(data)</p>
<p>median_val =></p>
<p></p>
<p>// Dispersion</p>
<p>std_val = stdev(data)</p>
<p>std_val =></p>
<p>var_val = variance(data)</p>
<p>var_val =></p>
<p></p>
<p>// Range</p>
<p>min_val = min(data)</p>
<p>max_val = max(data)</p>
<p>range_val = max_val - min_val</p>
<p>range_val =></p>`,
  },
  {
    id: "template-finance",
    name: "Financial Calculator",
    description: "Interest, loans, investments",
    icon: <Calculator className="h-4 w-4" />,
    template: `<p><strong>Financial Calculator</strong></p>
<p></p>
<p>// Loan Calculator</p>
<p>principal = 300000</p>
<p>annual_rate = 0.065</p>
<p>years = 30</p>
<p></p>
<p>r = annual_rate / 12</p>
<p>n = years * 12</p>
<p></p>
<p>monthly_payment = principal * (r * (1+r)^n) / ((1+r)^n - 1)</p>
<p>monthly_payment =></p>
<p></p>
<p>total_paid = monthly_payment * n</p>
<p>total_interest = total_paid - principal</p>
<p>total_interest =></p>`,
  },
];

export function CommandPalette({
  isOpen,
  onClose,
  onSave,
  onNew,
  onExport,
  onCopy,
  onClear,
  onToggleTheme,
  onInsertTemplate,
  onShowOnboarding,
  onOpenHelp,
  onOpenVariables,
  onOpenGraphs,
  onOpenExamples,
  isDarkMode,
}: CommandPaletteProps) {
  const [search, setSearch] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const commands = useMemo<Command[]>(() => {
    const baseCommands: Command[] = [
      {
        id: "save",
        name: "Save Document",
        description: "Save current document to database",
        icon: <Save className="h-4 w-4" />,
        shortcut: "⌘S",
        category: "actions",
        action: () => {
          onSave();
          onClose();
        },
      },
      {
        id: "new",
        name: "New Document",
        description: "Create a new blank document",
        icon: <FileText className="h-4 w-4" />,
        shortcut: "⌘N",
        category: "actions",
        action: () => {
          onNew();
          onClose();
        },
      },
      {
        id: "export",
        name: "Export as Markdown",
        description: "Download document as .md file",
        icon: <Download className="h-4 w-4" />,
        shortcut: "⌘E",
        category: "actions",
        action: () => {
          onExport();
          onClose();
        },
      },
      {
        id: "copy",
        name: "Copy to Clipboard",
        description: "Copy document content as text",
        icon: <Copy className="h-4 w-4" />,
        shortcut: "⌘C",
        category: "actions",
        action: () => {
          onCopy();
          onClose();
        },
      },
      {
        id: "clear",
        name: "Clear Document",
        description: "Delete all content",
        icon: <Trash2 className="h-4 w-4 text-destructive" />,
        shortcut: "⌘⌫",
        category: "actions",
        action: () => {
          onClear();
          onClose();
        },
      },
      {
        id: "theme",
        name: isDarkMode ? "Light Mode" : "Dark Mode",
        description: "Toggle color theme",
        icon: isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        shortcut: "⌘D",
        category: "actions",
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "variables",
        name: "Open Variables Panel",
        description: "View all defined variables",
        icon: <Variable className="h-4 w-4" />,
        shortcut: "⌘V",
        category: "navigation",
        action: () => {
          onOpenVariables();
          onClose();
        },
      },
      {
        id: "graphs",
        name: "Open Graphs Panel",
        description: "View all plots",
        icon: <TrendingUp className="h-4 w-4" />,
        shortcut: "⌘G",
        category: "navigation",
        action: () => {
          onOpenGraphs();
          onClose();
        },
      },
      {
        id: "examples",
        name: "Open Examples Panel",
        description: "Browse template examples",
        icon: <LayoutTemplate className="h-4 w-4" />,
        shortcut: "⌘T",
        category: "navigation",
        action: () => {
          onOpenExamples();
          onClose();
        },
      },
      {
        id: "help",
        name: "Open Help & Reference",
        description: "View documentation and keyboard shortcuts",
        icon: <BookOpen className="h-4 w-4" />,
        shortcut: "⌘/",
        category: "help",
        action: () => {
          onOpenHelp();
          onClose();
        },
      },
      {
        id: "onboarding",
        name: "Show Tutorial",
        description: "Restart the onboarding tutorial",
        icon: <Sparkles className="h-4 w-4" />,
        category: "help",
        action: () => {
          onShowOnboarding();
          onClose();
        },
      },
      {
        id: "shortcuts",
        name: "Keyboard Shortcuts",
        description: "View all keyboard shortcuts",
        icon: <Keyboard className="h-4 w-4" />,
        shortcut: "?",
        category: "help",
        action: () => {
          onOpenHelp();
          onClose();
        },
      },
    ];

    // Add templates
    TEMPLATES.forEach((t) => {
      baseCommands.push({
        id: t.id,
        name: `Insert: ${t.name}`,
        description: t.description,
        icon: t.icon,
        category: "templates",
        action: () => {
          onInsertTemplate(t.template);
          onClose();
        },
      });
    });

    return baseCommands;
  }, [
    isDarkMode,
    onClose,
    onClear,
    onCopy,
    onExport,
    onNew,
    onOpenExamples,
    onOpenGraphs,
    onOpenHelp,
    onOpenVariables,
    onSave,
    onShowOnboarding,
    onToggleTheme,
    onInsertTemplate,
  ]);

  const filteredCommands = useMemo(() => {
    if (!search) return commands;
    const lower = search.toLowerCase();
    return commands.filter(
      (c) =>
        c.name.toLowerCase().includes(lower) ||
        c.description?.toLowerCase().includes(lower)
    );
  }, [commands, search]);

  // Reset selection when search changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [search]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setSelectedIndex((i) =>
            i < filteredCommands.length - 1 ? i + 1 : 0
          );
          break;
        case "ArrowUp":
          e.preventDefault();
          setSelectedIndex((i) =>
            i > 0 ? i - 1 : filteredCommands.length - 1
          );
          break;
        case "Enter":
          e.preventDefault();
          if (filteredCommands[selectedIndex]) {
            filteredCommands[selectedIndex].action();
          }
          break;
        case "Escape":
          e.preventDefault();
          onClose();
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, filteredCommands, selectedIndex, onClose]);

  // Group commands by category
  const groupedCommands = useMemo(() => {
    const groups: Record<string, Command[]> = {};
    filteredCommands.forEach((cmd) => {
      if (!groups[cmd.category]) groups[cmd.category] = [];
      groups[cmd.category].push(cmd);
    });
    return groups;
  }, [filteredCommands]);

  const categoryLabels: Record<string, string> = {
    actions: "Actions",
    templates: "Templates",
    navigation: "Navigation",
    help: "Help",
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-0 gap-0 max-w-xl">
        <div className="border-b p-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-muted-foreground" />
            <Input
              placeholder="Search commands..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="border-0 shadow-none focus-visible:ring-0 text-base"
              autoFocus
            />
          </div>
        </div>

        <ScrollArea className="max-h-[400px]">
          <div className="p-2">
            {Object.entries(groupedCommands).map(([category, cmds]) => (
              <div key={category}>
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  {categoryLabels[category] || category}
                </div>
                {cmds.map((cmd, idx) => {
                  const globalIdx = filteredCommands.indexOf(cmd);
                  return (
                    <button
                      key={cmd.id}
                      className={cn(
                        "w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors",
                        globalIdx === selectedIndex
                          ? "bg-primary/10 text-primary"
                          : "hover:bg-muted"
                      )}
                      onClick={cmd.action}
                      onMouseEnter={() => setSelectedIndex(globalIdx)}
                    >
                      <div className="flex-shrink-0">{cmd.icon}</div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm">{cmd.name}</div>
                        {cmd.description && (
                          <div className="text-xs text-muted-foreground truncate">
                            {cmd.description}
                          </div>
                        )}
                      </div>
                      {cmd.shortcut && (
                        <kbd className="hidden sm:inline-flex h-5 items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
                          {cmd.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}

            {filteredCommands.length === 0 && (
              <div className="text-center py-8 text-muted-foreground">
                No commands found for "{search}"
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="border-t p-3 flex items-center justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-4">
            <span>
              <kbd className="px-1 py-0.5 rounded bg-muted">↑↓</kbd> navigate
            </span>
            <span>
              <kbd className="px-1 py-0.5 rounded bg-muted">↵</kbd> select
            </span>
            <span>
              <kbd className="px-1 py-0.5 rounded bg-muted">esc</kbd> close
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Hook for command palette keyboard shortcut
export function useCommandPalette() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((v) => !v), []);

  return { isOpen, open, close, toggle };
}
