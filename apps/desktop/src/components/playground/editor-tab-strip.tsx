"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Database, X } from "lucide-react";
import type { QueryFile } from "@/stores/useQueryFilesStore";
import { cn } from "@logixzen/ui/lib/utils";

interface ContextMenuState {
  fileId: string;
  index: number;
  x: number;
  y: number;
}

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
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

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

  useLayoutEffect(() => {
    if (contextMenu === null || menuRef.current === null) return;
    const rect = menuRef.current.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.max(8, Math.min(contextMenu.x, maxLeft));
    const nextY = Math.max(8, Math.min(contextMenu.y, maxTop));
    menuRef.current.style.left = `${nextX}px`;
    menuRef.current.style.top = `${nextY}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (contextMenu === null) return;
    const closeMenu = (): void => setContextMenu(null);
    const onPointerDown = (event: PointerEvent): void => {
      if (
        menuRef.current !== null &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeMenu();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", closeMenu);
    };
  }, [contextMenu]);

  const contextFile =
    contextMenu !== null
      ? (files.find((f) => f.id === contextMenu.fileId) ?? null)
      : null;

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
              <div
                key={file.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setContextMenu({
                    fileId: file.id,
                    index,
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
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
                      className="h-5 w-28 min-w-0 flex-1 border border-primary bg-background px-1 font-sans text-[11.5px] text-foreground outline-none"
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
            );
          })}
        </div>
      )}

      {savedNotice !== null ? (
        <span className="shrink-0 border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] text-success">
          exported {savedNotice}
        </span>
      ) : null}

      {contextMenu !== null && contextFile !== null ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Tab actions for ${contextFile.name}`}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-52 border border-border bg-popover p-1 text-[11.5px] text-popover-foreground"
        >
          <ContextMenuItem
            label="Rename"
            onSelect={() => {
              setContextMenu(null);
              setEditingId(contextFile.id);
              setDraft(contextFile.name);
            }}
          />
          <ContextMenuItem
            label="Save / Export .sql"
            shortcut="Ctrl+S"
            disabled={contextFile.content.trim().length === 0}
            onSelect={() => {
              setContextMenu(null);
              onExport(contextFile);
            }}
          />
          <ContextMenuItem
            label="Duplicate"
            onSelect={() => {
              setContextMenu(null);
              onDuplicate(contextFile.id);
            }}
          />
          <ContextMenuItem
            label="Copy File Name"
            onSelect={() => {
              setContextMenu(null);
              void navigator.clipboard?.writeText(contextFile.name).catch(() => undefined);
            }}
          />
          <ContextMenuItem
            label="Copy File Path"
            disabled={!contextFile.filePath}
            onSelect={() => {
              setContextMenu(null);
              if (contextFile.filePath) {
                void navigator.clipboard?.writeText(contextFile.filePath).catch(() => undefined);
              }
            }}
          />
          <div className="my-1 border-t border-border" role="separator" />
          <ContextMenuItem
            label="Close"
            shortcut="Ctrl+W"
            onSelect={() => {
              setContextMenu(null);
              onClose(contextFile.id);
            }}
          />
          <ContextMenuItem
            label="Close Others"
            disabled={files.length <= 1}
            onSelect={() => {
              setContextMenu(null);
              onCloseOthers(contextFile.id);
            }}
          />
          <ContextMenuItem
            label="Close to the Right"
            disabled={contextMenu.index >= files.length - 1}
            onSelect={() => {
              setContextMenu(null);
              onCloseToRight(contextFile.id);
            }}
          />
          <ContextMenuItem
            label="Close All"
            onSelect={() => {
              setContextMenu(null);
              onCloseAll();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function ContextMenuItem({
  label,
  shortcut,
  disabled,
  onSelect,
}: {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className="flex h-7 w-full items-center justify-between gap-4 px-2 text-left transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-40"
    >
      <span className="truncate">{label}</span>
      {shortcut ? (
        <span className="shrink-0 font-mono text-[9.5px] text-muted-dim">
          {shortcut}
        </span>
      ) : null}
    </button>
  );
}
