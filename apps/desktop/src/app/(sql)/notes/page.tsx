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
  ArrowRight,
  ArrowUp,
  BookOpen,
  FileText,
  FolderOpen,
  LayoutList,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@logixzen/ui/components/ui/accordion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@logixzen/ui/components/ui/dropdown-menu";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import {
  CategoryEditor,
  ImportNotesButton,
  NewNoteDialog,
  NoteInlineEditor,
  NoteListItem,
} from "@/components/notes/note-dialogs";
import { Markdown } from "@/components/markdown";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useIsDesktop } from "@/hooks/use-media-query";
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
  DialogDescription,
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
import type { Note } from "@/lib/packs/types";
import { cn } from "@logixzen/ui/lib/utils";

const NOTES_SIDEBAR_KEY = "logixzen.notesSidebar.collapsed";

function extractNoteOutline(note: Note): {
  sections: string[];
  summary: string;
} {
  const sections: string[] = [];
  let summary = "";
  let inCodeBlock = false;

  for (const rawLine of note.content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock || !line) continue;

    if (line === `# ${note.title}` || line.startsWith("# ")) continue;

    const headingMatch = /^#{2,3}\s+(.+)$/.exec(line);
    if (headingMatch) {
      if (sections.length < 3) {
        const cleanHeading = headingMatch[1]!
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/[`*_~]/g, "")
          .trim();
        if (cleanHeading && cleanHeading !== note.title) {
          sections.push(cleanHeading);
        }
      }
      continue;
    }

    if (
      !summary &&
      !line.startsWith("|") &&
      !line.startsWith("---") &&
      !line.startsWith(">") &&
      !line.startsWith("!")
    ) {
      const cleaned = line
        .replace(/^[-*+]\s+/, "")
        .replace(/^\d+\.\s+/, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/[`*_~]/g, "")
        .trim();
      if (cleaned.length >= 16) {
        summary = cleaned;
      }
    }
  }

  return { sections, summary };
}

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
  const schema = useSqlStore((state) => state.schema);

  const isDesktop = useIsDesktop();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showIndex, setShowIndex] = useState(true);
  const [editing, setEditing] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"note" | "list">("note");
  const [expandedCategories, setExpandedCategories] = useState<string[] | null>(null);
  const [newCategoryDraft, setNewCategoryDraft] = useState("");
  const [createDialogCategory, setCreateDialogCategory] = useState<string | null>(null);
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
        (n) => (noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) === activeWorkspaceId,
      ),
    [allNotes, noteWorkspace, activeWorkspaceId],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return notes
      .filter((note) =>
        term === ""
          ? true
          : note.title.toLowerCase().includes(term) ||
            note.category.toLowerCase().includes(term) ||
            note.content.toLowerCase().includes(term),
      )
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category) || a.title.localeCompare(b.title),
      );
  }, [notes, search]);

  const categories = useMemo(() => {
    const orderedCats = workspaceCategories(allNoteCategories, activeWorkspaceId);
    const seen = new Set<string>();
    const byCategory = new Map<string, Note[]>();
    for (const c of orderedCats) {
      if (!seen.has(c.name)) {
        seen.add(c.name);
        byCategory.set(c.name, []);
      }
    }
    for (const note of visible) {
      if (!seen.has(note.category)) {
        seen.add(note.category);
        byCategory.set(note.category, []);
      }
      byCategory.get(note.category)!.push(note);
    }
    return Array.from(byCategory.entries()).map(([name, items]) => ({
      name,
      notes: items,
      record: orderedCats.find((c) => c.name === name) ?? null,
    }));
  }, [allNoteCategories, visible, activeWorkspaceId]);

  const openedNote = selectedId
    ? (visible.find((note) => note.id === selectedId) ?? null)
    : null;
  const selected = showIndex ? openedNote : (openedNote ?? visible[0] ?? null);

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

  if (!hydrated) {
    return <LoadingSpinner />;
  }

  const selectNote = (note: Note): void => {
    setSelectedId(note.id);
    setShowIndex(false);
    setEditing(false);
    setMobilePane("note");
    setExpandedCategories((prev) => {
      const base = prev ?? [];
      return base.includes(note.category) ? base : [...base, note.category];
    });
  };

  const commitNewCategory = (): void => {
    const trimmed = newCategoryDraft.trim();
    if (!trimmed) return;
    createNoteCategory(trimmed, activeWorkspaceId);
    setNewCategoryDraft("");
    setExpandedCategories((prev) => {
      const base = prev ?? [];
      return base.includes(trimmed) ? base : [...base, trimmed];
    });
  };

  const commitRenameCategory = (): void => {
    if (!renamingCat) return;
    const trimmed = renamingCat.draft.trim();
    if (!trimmed) return;
    renameNoteCategory(renamingCat.oldName, trimmed, activeWorkspaceId);
    setExpandedCategories((prev) =>
      prev ? prev.map((c) => (c === renamingCat.oldName ? trimmed : c)) : null,
    );
    setRenamingCat(null);
  };

  const defaultExpanded =
    selected?.category
      ? [selected.category]
      : categories[0]?.name
        ? [categories[0].name]
        : [];
  const openCategories =
    search.trim().length > 0
      ? categories.filter((c) => c.notes.length > 0).map((c) => c.name)
      : (expandedCategories ?? defaultExpanded);

  const assistantDrawer = (
    <ContextualAssistantDrawer
      context={{
        page: "notes",
        open: assistantOpen,
        onClose: () => setAssistantOpen(false),
        dialect: activeDialect,
        engineName: activeEngineName,
        databaseName: activeDatasetId,
        getSchemaSummary: () => schema,
        notes: {
          note: allNotes.length === 0 ? null : (selected ?? null),
          activeCategory: selected?.category ?? "all",
        },
      }}
    />
  );

  if (allNotes.length === 0) {
    return (
      <PageShell
        title="Notes"
        subtitle="Study notes from your imported packs"
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
              Notes install standalone from resources, grouped by category.{" "}
              <Link
                href="/import/resources"
                className="text-primary hover:underline"
              >
                Install Study Notes
              </Link>{" "}
              or import a notes .json file.
            </p>
          </div>
          {assistantDrawer}
        </div>
      </PageShell>
    );
  }

  const nonEmptyCategories = categories.filter((cat) => cat.notes.length > 0);
  const hasActiveSearch = search.trim().length > 0;

  const indexView = (
    <div className="mx-auto min-h-full max-w-4xl border-x border-border bg-surface px-6 py-7 sm:px-12 sm:py-10">
      <div className="flex items-center justify-between border-b border-border pb-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-dim">
        <span>{activeWorkspace?.name ?? "SQL Notebook"}</span>
        <span>Notebook // Table of Contents</span>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6 pt-6">
        <div className="max-w-xl">
          <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-primary">
            Reference Index
          </div>
          <h1 className="mt-1.5 text-[26px] font-semibold leading-tight tracking-[-0.025em] text-foreground">
            Study Notebook
          </h1>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
            Structured chapters, SQL syntax guides, and annotated examples organized in reading order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasActiveSearch ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setSearch("")}
              className="gap-1.5"
            >
              <X className="size-3" />
              Clear filter
            </Button>
          ) : null}
          {selected ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowIndex(false)}
              className="gap-1.5"
            >
              <span className="max-w-44 truncate">Resume: {selected.title}</span>
              <ArrowRight className="size-3 shrink-0" />
            </Button>
          ) : null}
        </div>
      </header>

      {nonEmptyCategories.length > 1 ? (
        <nav
          aria-label="Chapters"
          className="flex flex-wrap items-center gap-1.5 border-b border-border/70 py-3"
        >
          <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-dim">
            Chapters
          </span>
          {nonEmptyCategories.map((cat, chapterIdx) => {
            const chapterNum = String(chapterIdx + 1).padStart(2, "0");
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => {
                  document
                    .getElementById(`note-chapter-${chapterIdx}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="flex items-center gap-1.5 border border-border bg-surface-alt/50 px-2.5 py-1 text-[11px] font-medium text-foreground/90 transition-colors hover:border-primary/60 hover:bg-primary/5 hover:text-foreground"
              >
                <span className="font-mono text-[10px] text-primary">
                  {chapterNum}
                </span>
                <span>{cat.name}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {nonEmptyCategories.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-20 text-center">
          <BookOpen className="size-6 text-muted-dim" />
          <p className="text-[12.5px] font-medium text-foreground">
            {hasActiveSearch ? "No matching notes in this notebook" : "No notes in this workspace yet"}
          </p>
          <p className="text-[11.5px] text-muted-dim">
            {hasActiveSearch
              ? "Try a different keyword or clear the search filter."
              : "Create your first note or import a study pack to populate this index."}
          </p>
        </div>
      ) : (
        <div className="mt-8 flex flex-col gap-10">
          {nonEmptyCategories.map((cat, chapterIdx) => {
            const chapterNum = String(chapterIdx + 1).padStart(2, "0");
            return (
              <section
                key={cat.name}
                id={`note-chapter-${chapterIdx}`}
                className="scroll-mt-6"
              >
                <div className="group flex flex-wrap items-center justify-between gap-2 border-l-2 border-primary border-b border-b-border bg-surface-alt/40 px-3.5 py-2.5">
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-primary">
                      CH {chapterNum}
                    </span>
                    <h2 className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-foreground">
                      {cat.name}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCreateDialogCategory(cat.name)}
                      className="flex h-6 items-center gap-1 border border-transparent px-2 text-[10.5px] text-muted-dim transition-colors hover:border-border hover:bg-surface hover:text-foreground"
                    >
                      <Plus className="size-3" />
                      Add note
                    </button>
                    {cat.notes[0] ? (
                      <button
                        type="button"
                        onClick={() => selectNote(cat.notes[0]!)}
                        className="flex h-6 items-center gap-1 border border-transparent px-2 font-mono text-[10.5px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                      >
                        Start
                        <ArrowRight className="size-3" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="divide-y divide-border/50 border-x border-b border-border/70">
                  {cat.notes.map((note, entryIdx) => {
                    const entryRef = `${chapterIdx + 1}.${entryIdx + 1}`;
                    const { sections, summary } = extractNoteOutline(note);
                    const isCurrent = selected?.id === note.id;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => selectNote(note)}
                        className={cn(
                          "group flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-surface-hover/50",
                          isCurrent && "bg-primary/5",
                        )}
                      >
                        <span className="mt-0.5 w-9 shrink-0 font-mono text-[11px] tabular-nums text-muted-dim transition-colors group-hover:text-primary">
                          {entryRef}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2.5">
                            <span
                              className={cn(
                                "text-[13.5px] font-semibold tracking-[-0.01em] transition-colors group-hover:text-primary",
                                isCurrent ? "text-primary" : "text-foreground",
                              )}
                            >
                              {note.title}
                            </span>
                            {isCurrent ? (
                              <span className="border border-primary/40 bg-primary/10 px-1.5 py-0 font-mono text-[9.5px] uppercase tracking-wider text-primary">
                                Reading
                              </span>
                            ) : null}
                            <span
                              aria-hidden="true"
                              className="hidden min-w-6 flex-1 border-b border-dotted border-border/70 transition-colors group-hover:border-primary/40 sm:inline-block"
                            />
                          </div>

                          {summary ? (
                            <p className="mt-1 line-clamp-1 text-[11.5px] leading-relaxed text-muted">
                              {summary}
                            </p>
                          ) : null}

                          {sections.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-muted-dim">
                              {sections.map((section, sIdx) => (
                                <span key={`${note.id}-sec-${sIdx}`} className="flex items-center gap-2">
                                  {sIdx > 0 ? <span className="text-border">/</span> : null}
                                  <span>{section}</span>
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <span className="mt-0.5 flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-muted-dim transition-colors group-hover:text-primary">
                          <span className="hidden sm:inline">Read</span>
                          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );

  const mainPane = (
    <div className="h-full min-h-0 overflow-y-auto bg-surface-alt/40">
      {showIndex ? (
        indexView
      ) : selected ? (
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
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setShowIndex(true);
                      setEditing(false);
                    }}
                    className="h-7 gap-1 px-2 text-[10.5px] text-muted hover:text-foreground"
                  >
                    <LayoutList className="size-3" />
                    Index
                  </Button>
                  <CategoryEditor
                    key={selected.id}
                    note={selected}
                    categories={categories.map((c) => c.name)}
                  />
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
                    <TooltipContent>Edit note content</TooltipContent>
                  </Tooltip>
                  <AlertDialog>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Delete note"
                            className="text-muted-dim hover:text-destructive"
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
                          variant="destructive"
                          onClick={() => {
                            removeNote(selected.id);
                            setSelectedId(null);
                            setShowIndex(true);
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
            </header>
            <div className="pt-5">
              <Markdown text={selected.content} />
            </div>
            <footer className="mt-10 border-t border-border pt-4 text-[10px] text-muted-dim">
              {activeWorkspace?.name ?? "Notebook"} · Chapter: {selected.category}
            </footer>
          </article>
        )
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-dim">
          <FileText className="size-6" />
          <span className="text-[12px]">
            {notes.length === 0
              ? "No notes in this workspace yet"
              : "Select a note from Notebook"}
          </span>
        </div>
      )}
    </div>
  );

  const renderSidebarList = (showCollapseButton: boolean): React.ReactElement => (
    <aside className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border pl-3 pr-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <FolderOpen className="size-3.5 shrink-0 text-primary" />
          <span className="section-label truncate">Notebook</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant={showIndex ? "secondary" : "ghost"}
            size="xs"
            onClick={() => {
              setShowIndex((prev) => !prev);
              setEditing(false);
              setMobilePane("note");
            }}
            className="h-6 gap-1 px-2 font-mono text-[10px] uppercase tracking-wider"
          >
            <LayoutList className="size-3" />
            Index
          </Button>
          {showCollapseButton ? (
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
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {categories.length === 0 ? (
          <p className="px-3 py-8 text-center text-[11px] text-muted-dim">
            No categories yet
          </p>
        ) : (
          <Accordion
            type="multiple"
            value={openCategories}
            onValueChange={setExpandedCategories}
          >
            {categories.map((cat, idx) => (
              <AccordionItem key={cat.name} value={cat.name}>
                <div className="group flex h-8 w-full items-center justify-between border-b border-border/50 bg-surface-alt/30 pr-1 transition-colors hover:bg-surface-hover/60">
                  <AccordionTrigger
                    headerClassName="min-w-0 flex-1"
                    className="w-full min-w-0 flex-row-reverse justify-end gap-2 px-2.5 py-0 pr-1 text-[12px] font-medium text-foreground/90 hover:text-foreground hover:no-underline [&_.accordion-chevron]:-rotate-90 [&[data-state=open]_.accordion-chevron]:rotate-0"
                  >
                    <span className="truncate">{cat.name}</span>
                  </AccordionTrigger>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${cat.name}`}
                        className="ml-auto flex size-6 shrink-0 items-center justify-center text-muted-dim opacity-75 transition-opacity hover:bg-surface-hover hover:text-foreground group-hover:opacity-100 data-[state=open]:bg-surface-hover data-[state=open]:text-foreground data-[state=open]:opacity-100"
                      >
                        <MoreHorizontal className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => setCreateDialogCategory(cat.name)}
                      >
                        <Plus />
                        New note here
                      </DropdownMenuItem>
                      {cat.record ? (
                        <>
                          <DropdownMenuItem
                            disabled={idx === 0}
                            onSelect={() =>
                              cat.record &&
                              reorderNoteCategory(cat.record.id, "up")
                            }
                          >
                            <ArrowUp />
                            Move up
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={idx === categories.length - 1}
                            onSelect={() =>
                              cat.record &&
                              reorderNoteCategory(cat.record.id, "down")
                            }
                          >
                            <ArrowDown />
                            Move down
                          </DropdownMenuItem>
                        </>
                      ) : null}
                      <DropdownMenuItem
                        onSelect={() =>
                          setRenamingCat({
                            oldName: cat.name,
                            draft: cat.name,
                          })
                        }
                      >
                        <Pencil />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() =>
                          removeNoteCategory(cat.name, activeWorkspaceId)
                        }
                      >
                        <Trash2 />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <AccordionContent className="pb-0">
                  <div className="ml-3 my-1 flex flex-col gap-px border-l border-border/70 pl-1.5 pr-1">
                    {cat.notes.length === 0 ? (
                      <p className="px-2 py-1.5 text-[11px] text-muted-dim">
                        No notes
                      </p>
                    ) : (
                      cat.notes.map((note) => (
                        <NoteListItem
                          key={note.id}
                          note={note}
                          active={!showIndex && selected?.id === note.id}
                          onSelect={() => selectNote(note)}
                        />
                      ))
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 border-t border-border bg-surface-alt/50 p-1.5">
        <Input
          value={newCategoryDraft}
          onChange={(e) => setNewCategoryDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitNewCategory();
          }}
          placeholder="New category..."
          aria-label="New note category"
          className="h-7 flex-1 border-border bg-surface px-2 text-[11px]"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              aria-label="Create note category"
              disabled={!newCategoryDraft.trim()}
              onClick={commitNewCategory}
            >
              <Plus className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Add category</TooltipContent>
        </Tooltip>
      </div>
    </aside>
  );

  return (
    <PageShell
      title="Notes"
      subtitle={`${activeWorkspace?.name ?? "Workspace"} · ${categories.length} ${categories.length === 1 ? "chapter" : "chapters"}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-48">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-dim" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search notes (Ctrl+K)"
              aria-label="Search notes"
              className="h-7 w-full border border-border bg-surface-alt pl-7 pr-6 text-[11.5px] outline-none transition-colors placeholder:text-muted-dim focus:border-primary/50"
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
          <NewNoteDialog
            categories={categories.map((c) => c.name)}
            onAdd={(note) => {
              addNote(note, activeWorkspaceId);
              selectNote(note);
            }}
          />
          <NewNoteDialog
            open={createDialogCategory !== null}
            onOpenChange={(next) => {
              if (!next) setCreateDialogCategory(null);
            }}
            initialCategory={createDialogCategory ?? undefined}
            categories={categories.map((c) => c.name)}
            hideTrigger
            onAdd={(note) => {
              addNote(note, activeWorkspaceId);
              selectNote(note);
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
      <div className="relative flex h-full min-h-0 flex-col">
        {!isDesktop ? (
          <div className="flex shrink-0 border-b border-border bg-surface">
            <button
              type="button"
              onClick={() => {
                setShowIndex(true);
                setMobilePane("note");
              }}
              className={cn(
                "h-8 flex-1 text-[11.5px] font-medium transition-colors",
                mobilePane === "note" && showIndex
                  ? "border-b-2 border-primary text-foreground"
                  : "text-muted-dim hover:text-foreground",
              )}
            >
              Index
            </button>
            <button
              type="button"
              onClick={() => {
                setShowIndex(false);
                setMobilePane("note");
              }}
              className={cn(
                "h-8 flex-1 border-l border-border text-[11.5px] font-medium transition-colors",
                mobilePane === "note" && !showIndex
                  ? "border-b-2 border-primary text-foreground"
                  : "text-muted-dim hover:text-foreground",
              )}
            >
              Note
            </button>
            <button
              type="button"
              onClick={() => setMobilePane("list")}
              className={cn(
                "h-8 flex-1 border-l border-border text-[11.5px] font-medium transition-colors",
                mobilePane === "list"
                  ? "border-b-2 border-primary text-foreground"
                  : "text-muted-dim hover:text-foreground",
              )}
            >
              Notebook
            </button>
          </div>
        ) : null}

        <div className="relative flex min-h-0 flex-1">
          {isDesktop ? (
            <Group
              orientation="horizontal"
              className="h-full min-h-0 min-w-0 flex-1"
            >
              <ResizablePanel minSize={200}>{mainPane}</ResizablePanel>

              <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

              <ResizablePanel
                panelRef={sidebarRef}
                defaultSize={sidebarCollapsed ? 32 : 268}
                minSize={180}
                maxSize={400}
                collapsible
                collapsedSize={32}
                onResize={handleSidebarResize}
              >
                {sidebarCollapsed ? (
                  <div className="flex h-full flex-col items-center border-l border-border bg-surface py-2">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Open notes sidebar"
                          onClick={toggleSidebar}
                          className="mb-4 flex size-7 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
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
                  renderSidebarList(true)
                )}
              </ResizablePanel>
            </Group>
          ) : (
            <div className="min-h-0 min-w-0 flex-1">
              {mobilePane === "note" ? mainPane : renderSidebarList(false)}
            </div>
          )}
          {assistantDrawer}
        </div>
      </div>

      {renamingCat ? (
        <Dialog open onOpenChange={(open) => !open && setRenamingCat(null)}>
          <DialogContent className="max-w-sm p-0">
            <DialogHeader className="border-b border-border bg-surface-alt px-4 py-3">
              <DialogTitle className="text-[13px]">
                Rename note category
              </DialogTitle>
              <DialogDescription className="text-[11px]">
                All notes in this category update automatically.
              </DialogDescription>
            </DialogHeader>
            <div className="px-4 py-4">
              <Input
                value={renamingCat.draft}
                onChange={(e) =>
                  setRenamingCat((prev) =>
                    prev ? { ...prev, draft: e.target.value } : null,
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRenameCategory();
                }}
                aria-label="Category name"
                autoFocus
              />
            </div>
            <DialogFooter className="mx-0 mb-0 border-t border-border px-4 py-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRenamingCat(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!renamingCat.draft.trim()}
                onClick={commitRenameCategory}
              >
                Rename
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
