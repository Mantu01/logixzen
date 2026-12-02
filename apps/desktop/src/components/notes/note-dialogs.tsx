"use client";

import { useRef, useState } from "react";
import { ChevronRight, Plus, Upload } from "lucide-react";
import { InstallReport, type InstallStatus } from "@/components/packs/install-report";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import { Label } from "@logixzen/ui/components/ui/label";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@logixzen/ui/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { parsePackFile } from "@/lib/packs/packs";
import type { Note, NotesPack } from "@/lib/packs/types";
import { usePackStore } from "@/stores/usePackStore";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

export function NoteInlineEditor({
  note,
  categories,
  onSave,
  onCancel,
}: {
  note: Note;
  categories: string[];
  onSave: (note: Note) => void;
  onCancel: () => void;
}): React.ReactElement {
  const [title, setTitle] = useState(note.title);
  const [category, setCategory] = useState(note.category);
  const [tagsText, setTagsText] = useState(note.tags.join(", "));
  const [content, setContent] = useState(note.content);

  const handleSave = (): void => {
    if (!title.trim() || !content.trim()) return;
    const parsedTags = tagsText
      .split(/[,·]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    onSave({
      ...note,
      title: title.trim(),
      category: category.trim() || "General",
      tags: parsedTags,
      content: content.trim(),
    });
  };

  return (
    <div className="mx-auto min-h-full max-w-3xl border-x border-border bg-surface px-5 py-6 sm:px-10 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <span className="section-label">Editing note</span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!title.trim() || !content.trim()}
            onClick={handleSave}
          >
            Save changes
          </Button>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-4">
        <div>
          <Label htmlFor="edit-note-title" className="section-label mb-1 block">
            Title
          </Label>
          <Input
            id="edit-note-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="edit-note-cat" className="section-label mb-1 block">
              Category
            </Label>
            <Input
              id="edit-note-cat"
              list="note-edit-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <datalist id="note-edit-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <Label htmlFor="edit-note-tags" className="section-label mb-1 block">
              Tags (comma-separated)
            </Label>
            <Input
              id="edit-note-tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>
        </div>
        <div>
          <Label htmlFor="edit-note-content" className="section-label mb-1 block">
            Markdown content
          </Label>
          <Textarea
            id="edit-note-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={18}
            className="font-mono text-[12px] leading-relaxed"
          />
        </div>
      </div>
    </div>
  );
}

export function ImportNotesButton({
  workspaceName,
  workspaceId,
  existingCategories,
}: {
  workspaceName: string;
  workspaceId: string;
  existingCategories: string[];
}): React.ReactElement {
  const addNote = usePackStore((state) => state.addNote);
  const [status, setStatus] = useState<InstallStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pendingNotes, setPendingNotes] = useState<Note[] | null>(null);
  const [targetCategory, setTargetCategory] = useState<string>("__preserve__");
  const inputRef = useRef<HTMLInputElement>(null);

  const readFile = async (file: File): Promise<void> => {
    try {
      const text = await file.text();
      const detected = parsePackFile(text);
      const parsed = detected?.result ?? null;
      if (
        detected === null ||
        parsed === null ||
        !parsed.ok ||
        parsed.data === null
      ) {
        setPendingNotes(null);
        setStatus({
          ok: false,
          issues: parsed?.issues ?? [{ path: "$", message: "Invalid JSON" }],
        });
        setMessage(null);
      } else if (detected.kind !== "notes") {
        setPendingNotes(null);
        setStatus({
          ok: false,
          issues: [
            {
              path: "file",
              message: `This is a ${detected.kind} file — pick a notes .json file`,
            },
          ],
        });
        setMessage(null);
      } else {
        const pack = parsed.data as NotesPack;
        setPendingNotes(pack.notes);
        setTargetCategory("__preserve__");
        setStatus(null);
        setMessage(null);
      }
    } catch (error: unknown) {
      setPendingNotes(null);
      setStatus({
        ok: false,
        issues: [{ path: "file", message: errorMessage(error) }],
      });
      setMessage(null);
    }
    setOpen(true);
  };

  const confirmImport = (): void => {
    if (!pendingNotes) return;
    let count = 0;
    for (const note of pendingNotes) {
      const category =
        targetCategory === "__preserve__" ? note.category : targetCategory;
      addNote({ ...note, category }, workspaceId);
      count += 1;
    }
    setPendingNotes(null);
    setStatus({ ok: true, issues: [] });
    setMessage(`${count} notes imported into ${workspaceName}`);
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 px-2 text-[11px]"
            onClick={() => inputRef.current?.click()}
          >
            <Upload className="size-3.5" /> Import
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Bulk import notes from a JSON pack into {workspaceName}
        </TooltipContent>
      </Tooltip>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Notes JSON file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void readFile(file);
          event.target.value = "";
        }}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setStatus(null);
            setMessage(null);
            setPendingNotes(null);
          }
        }}
      >
        <DialogContent className="max-w-md p-0">
          <DialogHeader className="border-b border-border bg-surface-alt px-4 py-3">
            <DialogTitle className="text-[13px]">Import notes</DialogTitle>
            <DialogDescription className="text-[11px]">
              Preview parsed notes and choose how categories map into{" "}
              {workspaceName}.
            </DialogDescription>
          </DialogHeader>
          {pendingNotes ? (
            <div className="flex flex-col gap-3 p-4 text-[12px]">
              <div className="border border-border bg-surface-alt px-3 py-2">
                <span className="font-semibold text-foreground">
                  {pendingNotes.length} notes
                </span>{" "}
                ready to import into{" "}
                <span className="font-mono text-primary">{workspaceName}</span>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="import-notes-category" className="section-label">
                  Category mapping
                </Label>
                <Select
                  value={targetCategory}
                  onValueChange={setTargetCategory}
                >
                  <SelectTrigger id="import-notes-category" className="h-8 text-[11.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="__preserve__">
                        Preserve original note categories
                      </SelectItem>
                      {existingCategories.map((c) => (
                        <SelectItem key={c} value={c}>
                          Assign all to: {c}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="max-h-36 divide-y divide-border overflow-y-auto border border-border">
                {pendingNotes.slice(0, 12).map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-medium">{n.title}</span>
                    <span className="font-mono text-[10px] text-muted-dim">
                      {targetCategory === "__preserve__"
                        ? n.category
                        : targetCategory}
                    </span>
                  </div>
                ))}
                {pendingNotes.length > 12 ? (
                  <div className="px-2.5 py-1 text-[10.5px] text-muted-dim">
                    +{pendingNotes.length - 12} more notes
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="p-4">
              <InstallReport status={status} message={message} />
            </div>
          )}
          <DialogFooter className="mx-0 mb-0 border-t border-border px-4 py-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpen(false)}
            >
              {pendingNotes ? "Cancel" : "Close"}
            </Button>
            {pendingNotes ? (
              <Button type="button" size="sm" onClick={confirmImport}>
                Import {pendingNotes.length} notes
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NewNoteDialog({
  categories,
  onAdd,
}: {
  categories: string[];
  onAdd: (note: Note) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(categories[0] ?? "SQL Basics");
  const [newCat, setNewCat] = useState("");
  const [tags, setTags] = useState("");
  const [content, setContent] = useState("");

  const resolvedCategory =
    category && (categories.length === 0 || categories.includes(category))
      ? category
      : (categories[0] ?? "SQL Basics");

  const save = (): void => {
    if (title.trim().length === 0 || content.trim().length === 0) return;
    const finalCategory =
      newCat.trim().length > 0 ? newCat.trim() : resolvedCategory;
    const splitTags = tags
      .split(/[,·]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    onAdd({
      id: `note-${crypto.randomUUID()}`,
      title: title.trim(),
      category: finalCategory,
      tags: splitTags,
      content: content.trim(),
    });
    setOpen(false);
    setTitle("");
    setContent("");
    setTags("");
    setNewCat("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button type="button" size="sm" className="h-7 gap-1.5 px-2 text-[11px]">
              <Plus className="size-3.5" /> New note
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Create a new study note</TooltipContent>
      </Tooltip>
      <DialogContent className="flex max-h-[85vh] max-w-lg flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="text-[13px]">Create Note</DialogTitle>
          <DialogDescription className="text-[11px]">
            Write a new Markdown study note and assign its category.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="new-note-title" className="section-label">
              Title
            </Label>
            <Input
              id="new-note-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Window Functions Cheat Sheet"
              className="h-8"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-note-cat" className="section-label">
                Category
              </Label>
              {categories.length > 0 ? (
                <Select value={resolvedCategory} onValueChange={setCategory}>
                  <SelectTrigger id="new-note-cat" size="sm" className="w-full text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {categories.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="new-note-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Category..."
                  className="h-8"
                />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="new-note-newcat" className="section-label">
                Or new category
              </Label>
              <Input
                id="new-note-newcat"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                placeholder="New category..."
                className="h-8"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="new-note-tags" className="section-label">
              Tags (comma-separated)
            </Label>
            <Input
              id="new-note-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="window, over, partition"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="new-note-content" className="section-label">
              Content (Markdown)
            </Label>
            <Textarea
              id="new-note-content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                "# Header\n\nExplanation and code:\n\n```sql\nSELECT ROW_NUMBER() OVER ();\n```"
              }
              rows={6}
              className="font-mono text-[11.5px]"
            />
          </div>
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t border-border px-4 py-2.5">
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={title.trim().length === 0 || content.trim().length === 0}
            onClick={save}
          >
            Save note
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function noteSnippet(content: string): string {
  for (const paragraph of content.split(/\n\n+/)) {
    const line = paragraph.trim().split("\n")[0]?.trim() ?? "";
    if (
      line.length === 0 ||
      /^([#>|]|```)/.test(line)
    ) {
      continue;
    }
    return line.replace(/[*`]/g, "").slice(0, 160);
  }
  return "";
}

export function NoteListItem({
  note,
  active,
  onSelect,
}: {
  note: Note;
  active: boolean;
  onSelect: () => void;
}): React.ReactElement {
  const snippet = noteSnippet(note.content);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group flex w-full flex-col gap-1 border-b border-border/60 px-3 py-2.5 text-left transition-colors",
        active ? "bg-primary/5" : "hover:bg-surface-hover",
      )}
    >
      <span className="flex items-center gap-1.5">
        {active ? (
          <ChevronRight className="size-3 shrink-0 text-primary" />
        ) : null}
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[12.5px]",
            active
              ? "font-semibold text-foreground"
              : "font-medium text-foreground/90",
          )}
        >
          {note.title}
        </span>
      </span>
      <span className="line-clamp-2 text-[10.5px] leading-snug text-muted-dim">
        {snippet}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          className={cn(
            "px-1 font-mono text-[9px] uppercase tracking-wider",
            active ? "text-primary" : "text-muted-dim",
          )}
        >
          {note.category}
        </span>
        {note.tags.slice(0, 2).map((tag) => (
          <span key={tag} className="text-[9px] text-muted-dim">
            #{tag}
          </span>
        ))}
      </span>
    </button>
  );
}

export function CategoryEditor({
  note,
  categories,
}: {
  note: Note;
  categories: string[];
}): React.ReactElement {
  const setNoteCategory = usePackStore((state) => state.setNoteCategory);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(note.category);

  const submit = (): void => {
    const trimmed = draft.trim();
    if (trimmed.length > 0) setNoteCategory(note.id, trimmed);
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(note.category);
        setOpen(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <button
              type="button"
              aria-label={`Category: ${note.category}. Change it`}
              className="bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary transition-colors hover:bg-primary/20"
            >
              {note.category}
            </button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>Change note category</TooltipContent>
      </Tooltip>
      <DialogContent className="max-w-sm p-0">
        <DialogHeader className="border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="text-[13px]">Note category</DialogTitle>
          <DialogDescription className="text-[11px]">
            Pick an existing category or type a new one — it is created on save.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-4 py-4">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
            aria-label="Category name"
            autoFocus
          />
          <div className="flex flex-wrap gap-1.5">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setDraft(category)}
                className={cn(
                  "border px-2 py-1 text-[10.5px] transition-colors",
                  category === draft
                    ? "border-primary/50 bg-primary/10 text-foreground"
                    : "border-border text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                {category}
              </button>
            ))}
          </div>
        </div>
        <DialogFooter className="mx-0 mb-0 border-t border-border px-4 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={draft.trim().length === 0}
            onClick={submit}
          >
            Assign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
