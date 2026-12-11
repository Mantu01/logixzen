"use client";

import { useCallback, useState } from "react";
import {
  Check,
  History,
  Play,
  Plus,
  Save,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export interface PlaygroundHistoryEntry {
  id: string;
  query: string;
  timestamp: number;
  success?: boolean;
}

export interface PlaygroundSnippetItem {
  id: string;
  title: string;
  sql: string;
}

interface ToolButtonProps {
  label: string;
  shortcut?: string;
  children: React.ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}

export function ToolButton({
  label,
  shortcut,
  children,
  disabled,
  onClick,
}: ToolButtonProps): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut ? (
          <kbd className="ml-1.5 border border-background/25 px-1 py-px font-mono text-[9px] text-background/85">
            {shortcut}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

function DialogCloseButton(): React.ReactElement {
  return (
    <DialogClose asChild>
      <Button type="button" variant="ghost" size="sm">
        <X data-icon="inline-start" /> Close
      </Button>
    </DialogClose>
  );
}

export function HistoryDialog({
  open,
  onOpenChange,
  history,
  onClear,
  onPick,
  shortcut = "Ctrl+H",
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  history: PlaygroundHistoryEntry[];
  onClear: () => void;
  onPick: (sql: string) => void;
  shortcut?: string;
}): React.ReactElement {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = open ?? internalOpen;
  const setIsOpen = onOpenChange ?? setInternalOpen;

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <ToolButton
        label="Query history"
        shortcut={shortcut}
        disabled={history.length === 0}
        onClick={() => setIsOpen(true)}
      >
        <History className="size-3.5" />
      </ToolButton>
      <DialogContent
        className="flex max-h-[80vh] max-w-xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <div className="flex shrink-0 items-start justify-between border-b border-border bg-surface-alt px-4 py-3">
          <div>
            <DialogTitle className="text-[13px]">Query history</DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px]">
              Click an entry to place it in the editor.
            </DialogDescription>
          </div>
          <span className="numeric text-[10.5px] text-muted-dim">
            {history.length} entries
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {history.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted-dim">
              No history yet
            </p>
          ) : (
            history.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  onPick(entry.query);
                  setIsOpen(false);
                }}
                className="flex w-full items-start gap-3 border-b border-border/50 px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-surface-hover"
              >
                <span
                  className={cn(
                    "mt-1.5 size-1.5 shrink-0",
                    entry.success === false ? "bg-error" : "bg-success",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[11.5px] text-foreground/90">
                    {entry.query}
                  </span>
                  <span className="text-[10px] text-muted-dim">
                    {new Date(entry.timestamp).toLocaleString()}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
        <div className="flex shrink-0 items-center justify-between border-t border-border px-4 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="gap-1.5 text-destructive hover:text-destructive"
            disabled={history.length === 0}
            onClick={onClear}
          >
            <Trash2 className="size-3" /> Clear
          </Button>
          <DialogCloseButton />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SnippetsDialog({
  sql,
  open: controlledOpen,
  onOpenChange,
  snippets,
  onSave,
  onDelete,
  onRename,
  onCreate,
  onPick,
  shortcut = "Ctrl+Shift+S",
}: {
  sql: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  snippets: PlaygroundSnippetItem[];
  onSave: (title: string, sql: string) => void;
  onDelete: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onCreate?: (title: string, sql: string) => void;
  onPick: (sql: string) => void;
  shortcut?: string;
}): React.ReactElement {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;
  const [saved, setSaved] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSql, setNewSql] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const save = useCallback(() => {
    const content = sql.trim();
    if (content.length === 0) return;
    const firstLine = (content.split("\n")[0] ?? "Snippet").slice(0, 60);
    onSave(firstLine, content);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1200);
  }, [sql, onSave]);

  const handleCreate = (): void => {
    if (!onCreate || !newTitle.trim() || !newSql.trim()) return;
    onCreate(newTitle.trim(), newSql.trim());
    setNewTitle("");
    setNewSql("");
    setCreating(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <ToolButton
        label="Saved snippets"
        shortcut={shortcut}
        onClick={() => setOpen(true)}
      >
        <Star className="size-3.5" />
      </ToolButton>
      <DialogContent
        className="flex max-h-[80vh] max-w-xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <div className="flex shrink-0 items-start justify-between border-b border-border bg-surface-alt px-4 py-3">
          <div>
            <DialogTitle className="text-[13px]">Saved snippets</DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px]">
              Keep useful queries around and reuse them.
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <span className="numeric text-[10.5px] text-muted-dim">
              {snippets.length} saved
            </span>
            {onCreate ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setCreating((v) => !v)}
              >
                <Plus data-icon="inline-start" /> New
              </Button>
            ) : null}
          </div>
        </div>

        {creating && onCreate ? (
          <div className="flex shrink-0 flex-col gap-2 border-b border-border bg-surface-alt/40 p-4">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Snippet title"
              className="h-7 font-mono text-xs"
            />
            <Textarea
              value={newSql}
              onChange={(e) => setNewSql(e.target.value)}
              placeholder="SELECT ..."
              className="min-h-16 font-mono text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="xs"
                onClick={handleCreate}
                disabled={!newTitle.trim() || !newSql.trim()}
              >
                Create
              </Button>
            </div>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {snippets.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted-dim">
              Save the current SQL to build your library.
            </p>
          ) : (
            snippets.map((snippet) => (
              <div
                key={snippet.id}
                className="group flex items-start gap-2 border-b border-border/50 px-4 py-2.5 transition-colors last:border-b-0 hover:bg-surface-hover"
              >
                {editingId === snippet.id && onRename ? (
                  <Input
                    autoFocus
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onBlur={() => {
                      if (editTitle.trim()) onRename(snippet.id, editTitle.trim());
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && editTitle.trim()) {
                        onRename(snippet.id, editTitle.trim());
                        setEditingId(null);
                      } else if (e.key === "Escape") {
                        setEditingId(null);
                      }
                    }}
                    className="h-7 flex-1 font-mono text-xs"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onPick(snippet.sql);
                      setOpen(false);
                    }}
                    onDoubleClick={() => {
                      if (!onRename) return;
                      setEditingId(snippet.id);
                      setEditTitle(snippet.title);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[12px] font-medium text-foreground/90">
                      {snippet.title}
                    </span>
                    <span className="block truncate font-mono text-[10.5px] text-muted-dim">
                      {snippet.sql}
                    </span>
                  </button>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Delete snippet ${snippet.title}`}
                      className="mt-0.5 text-muted-dim opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                      onClick={() => onDelete(snippet.id)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete snippet</TooltipContent>
                </Tooltip>
              </div>
            ))
          )}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-2.5">
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={saved || sql.trim().length === 0}
            onClick={save}
          >
            {saved ? (
              <Check className="size-3.5" />
            ) : (
              <Save className="size-3.5" />
            )}
            {saved ? "Saved" : "Save current SQL"}
          </Button>
          <DialogCloseButton />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RunButton({
  onClick,
  isLoading,
  disabled = false,
  shortcut = "Ctrl+Enter / F5",
}: {
  onClick: () => void;
  isLoading: boolean;
  disabled?: boolean;
  shortcut?: string;
}): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="sm"
          onClick={onClick}
          disabled={isLoading || disabled}
          className="h-7 shrink-0 px-2.5 text-[11px] font-medium"
        >
          {isLoading ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Play data-icon="inline-start" />
          )}
          Run
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Run SQL
        <kbd className="ml-1.5 border border-background/25 px-1 py-px font-mono text-[9px] text-background/85">
          {shortcut}
        </kbd>
      </TooltipContent>
    </Tooltip>
  );
}
