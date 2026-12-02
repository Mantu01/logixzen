"use client";

import { Database, FolderOpen, Plus } from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@logixzen/ui/components/ui/empty";

export function EmptyEditorState({
  onNew,
  onOpen,
}: {
  onNew: () => void;
  onOpen: () => void;
}): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center justify-center bg-editor p-6">
      <Empty className="max-w-sm flex-none border-solid px-8 py-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Database />
          </EmptyMedia>
          <EmptyTitle className="text-[14px]">No open SQL file</EmptyTitle>
          <EmptyDescription>
            Create a new query tab or open an existing .sql script from disk to
            browse schema and execute queries.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={onNew}
              className="h-8 px-3 text-[12px]"
            >
              <Plus data-icon="inline-start" />
              New file
            </Button>
            <Button
              type="button"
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
        </EmptyContent>
      </Empty>
    </div>
  );
}
