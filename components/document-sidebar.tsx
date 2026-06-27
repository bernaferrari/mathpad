"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  deleteLocalDocument,
  listLocalDocuments,
  type LocalDocument,
} from "@/lib/documents/local-store";
import { FileText, Trash2, Plus, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

interface DocumentSidebarProps {
  currentId?: string;
  onLoad: (doc: LocalDocument) => void;
  onNew: () => void;
  /** Bump to force re-list after saves */
  refreshToken?: number;
  className?: string;
}

export function DocumentSidebar({
  currentId,
  onLoad,
  onNew,
  refreshToken = 0,
  className,
}: DocumentSidebarProps) {
  const [docs, setDocs] = useState<LocalDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(() => {
    setLoading(true);
    try {
      setDocs(listLocalDocuments());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, refreshToken]);

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm("Delete this document?")) return;
    deleteLocalDocument(id);
    refresh();
  };

  return (
    <div className={cn("flex flex-col h-full border-r bg-muted/10", className)}>
      <div className="p-4 border-b flex items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-sm">Documents</h2>
          <p className="text-[10px] text-muted-foreground">Saved in this browser</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={refresh}
            title="Refresh list"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={onNew}
            title="New Document"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        {loading ? (
          <div className="flex justify-center p-4">
            <Loader2 className="animate-spin h-4 w-4 opacity-50" />
          </div>
        ) : docs.length === 0 ? (
          <div className="p-6 flex flex-col items-center gap-3 text-center">
            <p className="text-xs text-muted-foreground">
              No notebooks yet. Your work stays in this browser unless you sync.
            </p>
            <Button size="sm" onClick={onNew}>
              New notebook
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-1 p-2">
            {docs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => onLoad(doc)}
                className={cn(
                  "flex items-start gap-2 p-2 rounded-md text-left transition-colors hover:bg-muted/50 group",
                  currentId === doc.id ? "bg-muted" : "",
                )}
              >
                <FileText className="h-4 w-4 mt-1 opacity-50 shrink-0" />
                <div className="flex-1 overflow-hidden min-w-0">
                  <div className="font-medium text-sm truncate">{doc.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatDistanceToNow(new Date(doc.lastModified), {
                      addSuffix: true,
                    })}
                    {doc.engine === "starlark" ? " · Starlark" : ""}
                  </div>
                </div>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => handleDelete(e, doc.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") handleDelete(e as any, doc.id)
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-destructive/10 hover:text-destructive rounded"
                >
                  <Trash2 className="h-3 w-3" />
                </div>
              </button>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
