"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  FileText,
  FolderOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import { WorkspaceSwitcher } from "@/components/learn/WorkspaceSwitcher";
import {
  CategoryEditor,
  ImportNotesButton,
  NewNoteDialog,
  NoteInlineEditor,
  NoteListItem,
} from "@/components/notes/note-dialogs";
import {
  NoteBlock,
  splitNoteBlocks,
  type NoteMarkdownBlock,
} from "@/components/notes/note-markdown";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { useWorkspaceParamSync } from "@/hooks/use-workspace-param-sync";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { DEFAULT_WORKSPACE_ID, workspaceCategories } from "@/lib/categories";
import { cn } from "@logixzen/ui/lib/utils";

const NOTES_SIDEBAR_KEY = "logixzen.notesSidebar.collapsed";

function NotesContent(): React.ReactElement {
  const searchParams = useSearchParams();
  const workspaceParam = searchParams.get("workspace");
  useWorkspaceParamSync(workspaceParam);

  const workspaces = usePackStore((state) => state.workspaces);
  const activeWorkspaceId =
    usePackStore((state) => state.activeWorkspaceId) || DEFAULT_WORKSPACE_ID;
  const allNotes = usePackStore((state) => state.notes);
  const noteWorkspace = usePackStore((state) => state.noteWorkspace);
  const allNoteCategories = usePackStore((state) => state.noteCategories);
  const hydrated = usePackStore((state) => state.hydrated);
  const addNote = usePackStore((state) => state.addNote);
  const updateNote = usePackStore((state) => state.updateNote);
  const removeNote = usePackStore((state) => state.removeNote);
  const createNoteCategory = usePackStore((state) => state.createNoteCategory);
  const renameNoteCategory = usePackStore((state) => state.renameNoteCategory);
  const reorderNoteCategory = usePackStore(
    (state) => state.reorderNoteCategory,
  );
  const removeNoteCategory = usePackStore((state) => state.removeNoteCategory);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);

  const [search, setSearch] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [copiedBlock, setCopiedBlock] = useState<number | null>(null);
  const [newCategoryDraft, setNewCategoryDraft] = useState("");
  const [renamingCat, setRenamingCat] = useState<{
    oldName: string;
    draft: string;
  } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const {
    panelRef: sidebarRef,
    collapsed: sidebarCollapsed,
    toggle: toggleSidebar,
    handleResize: handleSidebarResize,
  } = usePanelCollapse(NOTES_SIDEBAR_KEY);

  const activeWorkspace = useMemo(
    () =>
      workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0],
    [workspaces, activeWorkspaceId],
  );

  const notes = useMemo(
    () =>
      allNotes.filter(
        (n) =>
          (noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) === activeWorkspaceId,
      ),
    [allNotes, noteWorkspace, activeWorkspaceId],
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    const orderedCats = workspaceCategories(allNoteCategories, activeWorkspaceId);
    for (const cat of orderedCats) {
      counts.set(cat.name, 0);
    }
    for (const note of notes) {
      counts.set(note.category, (counts.get(note.category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({
      name,
      count,
      record: orderedCats.find((c) => c.name === name) ?? null,
    }));
  }, [allNoteCategories, notes, activeWorkspaceId]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return notes
      .filter((note) =>
        categoryFilter === "all" ? true : note.category === categoryFilter,
      )
      .filter((note) =>
        selectedTag === null ? true : note.tags.includes(selectedTag),
      )
      .filter((note) =>
        term === ""
          ? true
          : note.title.toLowerCase().includes(term) ||
            note.content.toLowerCase().includes(term) ||
            note.tags.some((tag) => tag.toLowerCase().includes(term)),
      )
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category) || a.title.localeCompare(b.title),
      );
  }, [notes, search, categoryFilter, selectedTag]);

  const selected =
    visible.find((note) => note.id === selectedId) ?? visible[0] ?? null;

  const blocks = useMemo(
    () => (selected ? splitNoteBlocks(selected.content) : []),
    [selected],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
      } else if (mod && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const copyCode = (block: NoteMarkdownBlock, index: number): void => {
    if (block.kind !== "code") return;
    void navigator.clipboard.writeText(block.text);
    setCopiedBlock(index);
    window.setTimeout(() => setCopiedBlock(null), 1200);
  };

  if (hydrated && allNotes.length === 0) {
    return (
      <PageShell
        title="Notes"
        subtitle="Study notes from your imported packs"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <WorkspaceSwitcher />
            <NewNoteDialog
              categories={[]}
              onAdd={(n) => addNote(n, activeWorkspaceId)}
            />
            <ImportNotesButton
              workspaceName={activeWorkspace?.name ?? "SQL Practice"}
              workspaceId={activeWorkspaceId}
              existingCategories={[]}
            />
            <AddonAssistantControl
              open={assistantOpen}
              onToggle={() => setAssistantOpen((prev) => !prev)}
            />
          </div>
        }
      >
        <div className="relative flex h-full min-h-0">
          <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <BookOpen className="size-8 text-muted-dim" />
            <p className="text-[13px] font-medium">No notes yet</p>
            <p className="max-w-sm text-[11.5px] text-muted-dim">
              Notes arrive with a resource install, grouped by category.{" "}
              <Link
                href="/import/resources"
                className="text-primary hover:underline"
              >
                Install a resource
              </Link>{" "}
              or import a notes .json file.
            </p>
          </div>
          <ContextualAssistantDrawer
            context={{
              page: "notes",
              open: assistantOpen,
              onClose: () => setAssistantOpen(false),
              dialect: activeDialect,
              engineName: activeEngineName,
              databaseName: activeDatasetId,
              getSchemaSummary: () => [],
              notes: {
                note: null,
                activeCategory: categoryFilter,
              },
            }}
          />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Notes"
      subtitle={
        hydrated
          ? `${activeWorkspace?.name ?? "Workspace"} · ${notes.length} notes · ${categories.length} categories`
          : undefined
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <WorkspaceSwitcher />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-dim" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search notes (Ctrl+K)"
              aria-label="Search notes"
              className="h-7 w-full border border-border bg-surface-alt pl-7 pr-6 text-[11.5px] outline-none transition-colors placeholder:text-muted-dim focus:border-primary/50 sm:w-48"
            />
            {search.length > 0 ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-dim hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Clear search</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
          {selectedTag !== null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setSelectedTag(null)}
                  className="flex h-7 items-center gap-1 border border-primary/50 bg-primary/10 px-2 font-mono text-[10.5px] text-primary transition-colors hover:bg-primary/20"
                >
                  <Tag className="size-3" />#{selectedTag}
                  <X className="size-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Clear tag filter</TooltipContent>
            </Tooltip>
          ) : null}
          <NewNoteDialog
            categories={categories.map((c) => c.name)}
            onAdd={(note) => {
              addNote(note, activeWorkspaceId);
              setSelectedId(note.id);
              setEditing(false);
            }}
          />
          <ImportNotesButton
            workspaceName={activeWorkspace?.name ?? "SQL Practice"}
            workspaceId={activeWorkspaceId}
            existingCategories={categories.map((c) => c.name)}
          />
          <AddonAssistantControl
            open={assistantOpen}
            onToggle={() => setAssistantOpen((prev) => !prev)}
          />
        </div>
      }
      bodyClassName="overflow-hidden"
    >
      <div className="relative flex h-full min-h-0">
        <Group orientation="horizontal" className="h-full min-h-0 min-w-0 flex-1">
          <ResizablePanel minSize={220}>
            <div className="h-full min-h-0 overflow-y-auto bg-surface-alt/40">
              {selected ? (
                editing ? (
                  <NoteInlineEditor
                    key={`edit-${selected.id}`}
                    note={selected}
                    categories={categories.map((c) => c.name)}
                    onCancel={() => setEditing(false)}
                    onSave={(updated) => {
                      updateNote(updated);
                      setEditing(false);
                    }}
                  />
                ) : (
                  <article className="mx-auto min-h-full max-w-3xl border-x border-border bg-surface px-5 py-6 sm:px-10 sm:py-8">
                    <header className="border-b border-border pb-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CategoryEditor
                            key={selected.id}
                            note={selected}
                            categories={categories.map((c) => c.name)}
                          />
                          <span className="numeric text-[10.5px] text-muted-dim">
                            {selected.tags.length} tags
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditing(true)}
                                className="h-7 gap-1 px-2 text-[11px] text-muted hover:text-foreground"
                              >
                                <Pencil className="size-3" />
                                Edit
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Edit note content and tags</TooltipContent>
                          </Tooltip>
                          <AlertDialog>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="Delete note"
                                    className="text-muted-dim hover:text-error"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </AlertDialogTrigger>
                              </TooltipTrigger>
                              <TooltipContent>Delete this note</TooltipContent>
                            </Tooltip>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  Delete note {selected.title}?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  This note will be permanently removed from this
                                  workspace.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                  onClick={() => {
                                    removeNote(selected.id);
                                    setSelectedId(null);
                                  }}
                                >
                                  Delete note
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                      <h1 className="mt-3 text-[20px] font-semibold leading-snug tracking-[-0.01em]">
                        {selected.title}
                      </h1>
                      {selected.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {selected.tags.map((tag) => {
                            const isTagActive = selectedTag === tag;
                            return (
                              <Tooltip key={tag}>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedTag(isTagActive ? null : tag)
                                    }
                                    className={cn(
                                      "border px-1.5 py-px font-mono text-[10px] transition-colors",
                                      isTagActive
                                        ? "border-primary bg-primary/15 text-primary"
                                        : "border-border bg-surface-alt text-muted hover:border-primary/40 hover:text-foreground",
                                    )}
                                  >
                                    #{tag}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {isTagActive
                                    ? `Clear #${tag} filter`
                                    : `Filter notes tagged #${tag}`}
                                </TooltipContent>
                              </Tooltip>
                            );
                          })}
                        </div>
                      ) : null}
                    </header>
                    <div className="flex flex-col gap-4 pt-5">
                      {blocks.map((block, index) => (
                        <NoteBlock
                          key={index}
                          block={block}
                          activeDialect={activeDialect}
                          copied={copiedBlock === index}
                          onCopy={() => copyCode(block, index)}
                        />
                      ))}
                    </div>
                    <footer className="mt-10 border-t border-border pt-4 text-[10px] text-muted-dim">
                      {notes.length} notes in {activeWorkspace?.name ?? "workspace"} · offline markdown library
                    </footer>
                  </article>
                )
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-dim">
                  <FileText className="size-6" />
                  <span className="text-[12px]">
                    {notes.length === 0
                      ? "No notes in this workspace yet"
                      : "Select a note from the right panel"}
                  </span>
                </div>
              )}
            </div>
          </ResizablePanel>

          <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

          <ResizablePanel
            panelRef={sidebarRef}
            defaultSize={sidebarCollapsed ? 32 : 280}
            minSize={180}
            maxSize={420}
            collapsible
            collapsedSize={32}
            onResize={handleSidebarResize}
          >
            {sidebarCollapsed ? (
              <div className="flex h-full flex-col items-center gap-2 bg-surface pt-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="Open notes sidebar"
                      onClick={toggleSidebar}
                      className="flex size-7 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
                    >
                      <PanelRightOpen className="size-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="left">
                    Expand Notes sidebar (Ctrl+B)
                  </TooltipContent>
                </Tooltip>
                <span className="rotate-90 font-mono text-[10px] uppercase tracking-widest text-muted-dim">
                  Notes
                </span>
              </div>
            ) : (
              <aside className="flex h-full min-h-0 flex-col bg-surface">
                <div className="flex h-8 shrink-0 items-center justify-between border-b border-border pl-2.5 pr-1.5">
                  <div className="flex items-center gap-1.5">
                    <FolderOpen className="size-3 text-primary" />
                    <span className="section-label">Categories & Notes</span>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Close notes sidebar"
                        onClick={toggleSidebar}
                        className="flex size-6 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
                      >
                        <PanelRightClose className="size-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">
                      Collapse Notes sidebar (Ctrl+B)
                    </TooltipContent>
                  </Tooltip>
                </div>

                <div className="max-h-56 shrink-0 overflow-y-auto border-b border-border bg-surface-alt/40 p-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter("all")}
                    className={cn(
                      "flex h-7 w-full items-center justify-between px-2 text-[11px] transition-colors",
                      categoryFilter === "all"
                        ? "bg-accent font-semibold text-accent-foreground"
                        : "text-muted hover:bg-surface-hover hover:text-foreground",
                    )}
                  >
                    <span>All notes</span>
                    <span className="numeric font-mono text-[10px] text-muted-dim">
                      {notes.length}
                    </span>
                  </button>
                  {categories.map((cat, idx) => (
                    <div
                      key={cat.name}
                      className={cn(
                        "group flex h-7 items-center gap-1 px-2 text-[11px] transition-colors",
                        categoryFilter === cat.name
                          ? "bg-accent font-semibold text-accent-foreground"
                          : "text-muted hover:bg-surface-hover hover:text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setCategoryFilter(cat.name)}
                        className="min-w-0 flex-1 truncate text-left"
                      >
                        {cat.name}
                      </button>
                      <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                        {cat.record ? (
                          <>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Move ${cat.name} up`}
                                  disabled={idx === 0}
                                  onClick={() =>
                                    cat.record &&
                                    reorderNoteCategory(cat.record.id, "up")
                                  }
                                  className="flex size-5 items-center justify-center text-muted-dim hover:text-foreground disabled:opacity-30"
                                >
                                  <ArrowUp className="size-2.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Move up</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Move ${cat.name} down`}
                                  disabled={idx === categories.length - 1}
                                  onClick={() =>
                                    cat.record &&
                                    reorderNoteCategory(cat.record.id, "down")
                                  }
                                  className="flex size-5 items-center justify-center text-muted-dim hover:text-foreground disabled:opacity-30"
                                >
                                  <ArrowDown className="size-2.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Move down</TooltipContent>
                            </Tooltip>
                          </>
                        ) : null}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Rename ${cat.name}`}
                              onClick={() =>
                                setRenamingCat({
                                  oldName: cat.name,
                                  draft: cat.name,
                                })
                              }
                              className="flex size-5 items-center justify-center text-muted-dim hover:text-foreground"
                            >
                              <Pencil className="size-2.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Rename category</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Remove ${cat.name}`}
                              onClick={() => {
                                removeNoteCategory(cat.name, activeWorkspaceId);
                                if (categoryFilter === cat.name) {
                                  setCategoryFilter("all");
                                }
                              }}
                              className="flex size-5 items-center justify-center text-muted-dim hover:text-destructive"
                            >
                              <Trash2 className="size-2.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Delete category</TooltipContent>
                        </Tooltip>
                      </div>
                      <span className="numeric font-mono text-[10px] text-muted-dim">
                        {cat.count}
                      </span>
                    </div>
                  ))}
                  <div className="mt-1 flex items-center gap-1 border-t border-border/60 pt-1">
                    <Input
                      value={newCategoryDraft}
                      onChange={(e) => setNewCategoryDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newCategoryDraft.trim()) {
                          createNoteCategory(newCategoryDraft, activeWorkspaceId);
                          setNewCategoryDraft("");
                        }
                      }}
                      placeholder="Add category..."
                      aria-label="New note category"
                      className="h-6 flex-1 border-border bg-surface px-2 text-[11px]"
                    />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          aria-label="Create note category"
                          disabled={!newCategoryDraft.trim()}
                          onClick={() => {
                            createNoteCategory(
                              newCategoryDraft,
                              activeWorkspaceId,
                            );
                            setNewCategoryDraft("");
                          }}
                        >
                          <Plus className="size-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Add note category</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  {visible.length === 0 ? (
                    <p className="px-3 py-8 text-center text-[11px] text-muted-dim">
                      No notes match the current filter
                    </p>
                  ) : null}
                  {visible.map((note) => (
                    <NoteListItem
                      key={note.id}
                      note={note}
                      active={selected?.id === note.id}
                      onSelect={() => {
                        setSelectedId(note.id);
                        setEditing(false);
                      }}
                    />
                  ))}
                </div>
              </aside>
            )}
          </ResizablePanel>
        </Group>
        <ContextualAssistantDrawer
          context={{
            page: "notes",
            open: assistantOpen,
            onClose: () => setAssistantOpen(false),
            dialect: activeDialect,
            engineName: activeEngineName,
            databaseName: activeDatasetId,
            getSchemaSummary: () => [],
            notes: {
              note: selected ?? null,
              activeCategory: categoryFilter,
            },
          }}
        />
      </div>

      {renamingCat ? (
        <Dialog open onOpenChange={(open) => !open && setRenamingCat(null)}>
          <DialogContent className="max-w-sm p-0">
            <DialogHeader className="border-b border-border bg-surface-alt px-4 py-3">
              <DialogTitle className="text-[13px]">
                Rename note category
              </DialogTitle>
            </DialogHeader>
            <div className="px-4 py-4">
              <Input
                value={renamingCat.draft}
                onChange={(e) =>
                  setRenamingCat({ ...renamingCat, draft: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && renamingCat.draft.trim()) {
                    renameNoteCategory(
                      renamingCat.oldName,
                      renamingCat.draft,
                      activeWorkspaceId,
                    );
                    if (categoryFilter === renamingCat.oldName) {
                      setCategoryFilter(renamingCat.draft.trim());
                    }
                    setRenamingCat(null);
                  }
                }}
                autoFocus
              />
            </div>
            <DialogFooter className="border-t border-border px-4 py-2.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRenamingCat(null)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={!renamingCat.draft.trim()}
                onClick={() => {
                  renameNoteCategory(
                    renamingCat.oldName,
                    renamingCat.draft,
                    activeWorkspaceId,
                  );
                  if (categoryFilter === renamingCat.oldName) {
                    setCategoryFilter(renamingCat.draft.trim());
                  }
                  setRenamingCat(null);
                }}
              >
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </PageShell>
  );
}

export default function NotesPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <NotesContent />
    </Suspense>
  );
}
