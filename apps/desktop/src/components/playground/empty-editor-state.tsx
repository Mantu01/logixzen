"use client";

import { Database, FolderOpen, Plus } from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";

export function EmptyEditorState({
  onNew,
  onOpen,
}: {
  onNew: () => void;
  onOpen: () => void;
}): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center justify-center bg-editor p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 border border-border bg-surface px-8 py-8 text-center">
        <span className="flex size-10 items-center justify-center border border-border bg-surface-alt text-muted-dim">
          <Database className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="text-[14px] font-semibold text-foreground">
            No open SQL file
          </h2>
          <p className="text-[12px] leading-relaxed text-muted-dim">
            Create a new query tab or open an existing .sql script from disk to
            browse schema and execute queries.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onNew} className="h-8 px-3 text-[12px]">
            <Plus data-icon="inline-start" />
            New file
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpen}
            className="h-8 border-border px-3 text-[12px]"
          >
            <FolderOpen data-icon="inline-start" />
            Open .sql
          </Button>
        </div>
        <div className="flex items-center gap-3 pt-1 font-mono text-[10px] text-muted-dim">
          <span>Ctrl+N new</span>
          <span>Ctrl+O open</span>
        </div>
      </div>
    </div>
  );
}
