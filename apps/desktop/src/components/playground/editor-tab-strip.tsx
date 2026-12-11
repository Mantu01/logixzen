"use client";

import { useRef, useState } from "react";
import { Database, X } from "lucide-react";
import type { QueryFile } from "@/stores/useQueryFilesStore";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@logixzen/ui/components/ui/context-menu";
import { cn } from "@logixzen/ui/lib/utils";

export function EditorTabStrip({
  files,
  activeId,
  savedNotice,
  onSelect,
  onClose,
  onRename,
  onExport,
  onDuplicate,
  onCloseOthers,
  onCloseToRight,
  onCloseAll,
}: {
  files: QueryFile[];
  activeId: string | null;
  savedNotice: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onExport: (file: QueryFile) => void;
  onDuplicate: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseToRight: (id: string) => void;
  onCloseAll: () => void;
}): React.ReactElement {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const commitRename = (id: string): void => {
    const trimmed = draft.trim();
    if (trimmed.length > 0) {
      onRename(id, trimmed);
    }
    setEditingId(null);
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>): void => {
    if (!scrollRef.current || Math.abs(event.deltaY) === 0) return;
    scrollRef.current.scrollLeft += event.deltaY;
  };

  return (
    <div className="flex min-w-0 items-center justify-between gap-2 bg-surface-alt/55 px-2">
      {files.length === 0 ? (
        <span className="px-1 py-1.5 text-[11.5px] text-muted-dim">
          No open SQL files
        </span>
      ) : (
        <div
          ref={scrollRef}
          role="tablist"
          aria-label="Open query files"
          onWheel={handleWheel}
          className="scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1"
        >
          {files.map((file, index) => {
            const active = file.id === activeId;
            const isEditing = editingId === file.id;
            const isDirty =
              file.savedContent !== undefined
                ? file.content !== file.savedContent
                : file.content.length > 0;
            return (
              <ContextMenu key={file.id}>
                <ContextMenuTrigger asChild>
                  <div
                    className={cn(
                      "group relative flex h-7 min-w-[116px] max-w-[196px] shrink-0 items-center border transition-colors",
                      active
                        ? "border-border border-t-2 border-t-primary bg-surface text-foreground"
                        : "border-transparent bg-transparent text-muted-dim hover:border-border/70 hover:bg-surface/60 hover:text-foreground",
                    )}
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1.5 px-2">
                        <Database
                          className={cn(
                            "size-3.5 shrink-0",
                            active ? "text-primary" : "text-muted-dim",
                          )}
                        />
                        <input
                          autoFocus
                          value={draft}
                          aria-label="Rename query file"
                          onChange={(event) => setDraft(event.target.value)}
                          onBlur={() => commitRename(file.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              commitRename(file.id);
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              setEditingId(null);
                            }
                          }}
                          className="w-full min-w-0 bg-surface-alt px-1 text-[11.5px] text-foreground outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onSelect(file.id)}
                        onDoubleClick={() => {
                          setEditingId(file.id);
                          setDraft(file.name);
                        }}
                        className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2.5 pr-1 text-left"
                      >
                        <Database
                          className={cn(
                            "size-3.5 shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-muted-dim group-hover:text-foreground/80",
                          )}
                        />
                        <span
                          className={cn(
                            "truncate text-[11.5px]",
                            active ? "font-medium text-foreground" : "font-normal",
                          )}
                        >
                          {file.name}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`Close ${file.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onClose(file.id);
                      }}
                      className="mr-1 flex size-5 shrink-0 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
                    >
                      {isDirty ? (
                        <>
                          <span
                            className="size-1.5 bg-warning group-hover:hidden"
                            aria-label="Unsaved changes"
                          />
                          <X className="hidden size-3 group-hover:block" />
                        </>
                      ) : (
                        <X
                          className={cn(
                            "size-3 transition-opacity",
                            active
                              ? "opacity-65 group-hover:opacity-100"
                              : "opacity-0 group-hover:opacity-100",
                          )}
                        />
                      )}
                    </button>
                  </div>
                </ContextMenuTrigger>

                <ContextMenuContent className="w-52">
                  <ContextMenuItem
                    onSelect={() => {
                      setEditingId(file.id);
                      setDraft(file.name);
                    }}
                  >
                    Rename
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={file.content.trim().length === 0}
                    onSelect={() => onExport(file)}
                  >
                    Save / Export .sql
                    <ContextMenuShortcut>Ctrl+S</ContextMenuShortcut>
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => onDuplicate(file.id)}>
                    Duplicate
                  </ContextMenuItem>
                  <ContextMenuItem
                    onSelect={() => {
                      void navigator.clipboard
                        ?.writeText(file.name)
                        .catch(() => undefined);
                    }}
                  >
                    Copy File Name
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={!file.filePath}
                    onSelect={() => {
                      if (file.filePath) {
                        void navigator.clipboard
                          ?.writeText(file.filePath)
                          .catch(() => undefined);
                      }
                    }}
                  >
                    Copy File Path
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => onClose(file.id)}>
                    Close
                    <ContextMenuShortcut>Ctrl+W</ContextMenuShortcut>
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={files.length <= 1}
                    onSelect={() => onCloseOthers(file.id)}
                  >
                    Close Others
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={index >= files.length - 1}
                    onSelect={() => onCloseToRight(file.id)}
                  >
                    Close to the Right
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => onCloseAll()}>
                    Close All
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      )}

      {savedNotice !== null ? (
        <span className="shrink-0 border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] text-success">
          exported {savedNotice}
        </span>
      ) : null}
    </div>
  );
}
