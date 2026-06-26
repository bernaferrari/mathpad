"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  getDocuments,
  deleteDocument,
} from "@/app/actions/documents";
import type { Document } from "@/lib/db/schema";
import { FileText, Trash2, Plus, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

interface DocumentSidebarProps {
  currentId?: string;
  onLoad: (doc: any) => void;
  onNew: () => void;
  className?: string;
}

export function DocumentSidebar({
  currentId,
  onLoad,
  onNew,
  className,
}: DocumentSidebarProps) {
  const [docs, setDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await getDocuments();
      setDocs(data);
    } catch (e) {
      console.error("Failed to load documents", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm("Delete this document?")) return;
    await deleteDocument(id);
    await refresh();
  };

  return (
    <div className={cn("flex flex-col h-full border-r bg-muted/10", className)}>
      <div className="p-4 border-b flex items-center justify-between">
        <h2 className="font-semibold text-sm">My Documents</h2>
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

      <ScrollArea className="flex-1">
        {loading ? (
          <div className="flex justify-center p-4">
            <Loader2 className="animate-spin h-4 w-4 opacity-50" />
          </div>
        ) : docs.length === 0 ? (
          <div className="p-4 text-xs text-muted-foreground text-center">
            No documents saved.
          </div>
        ) : (
          <div className="flex flex-col gap-1 p-2">
            {docs.map((doc) => (
              <button
                key={doc.id}
                onClick={() => onLoad(doc)}
                className={cn(
                  "flex items-start gap-2 p-2 rounded-md text-left transition-colors hover:bg-muted/50 group",
                  currentId === doc.id ? "bg-muted" : "",
                )}
              >
                <FileText className="h-4 w-4 mt-1 opacity-50" />
                <div className="flex-1 overflow-hidden">
                  <div className="font-medium text-sm truncate">
                    {doc.title}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatDistanceToNow(new Date(doc.lastModified), {
                      addSuffix: true,
                    })}
                  </div>
                </div>
                <div
                  role="button"
                  onClick={(e) => handleDelete(e, doc.id)}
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
