"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Group,
  Panel,
  Separator,
  usePanelRef,
  type PanelSize,
} from "react-resizable-panels";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Search,
  X,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@logixzen/ui/components/ui/empty";
import { Input } from "@logixzen/ui/components/ui/input";
import { cn } from "@logixzen/ui/lib/utils";
import {
  getAllDialectNotes,
  getDialectNote,
} from "@/features/dialect-notes/dialectNotes";

interface Props {
  noteId?: string;
}

export function DialectNotesContent({ noteId }: Props): React.ReactElement {
  const router = useRouter();
  const [allNotes] = useState(() => getAllDialectNotes());
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [indexCollapsed, setIndexCollapsed] = useState(false);
  const [mobileIndexOpen, setMobileIndexOpen] = useState(false);
  const indexCollapsedRef = useRef(false);
  const indexPanelRef = usePanelRef();

  const filteredNotes = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allNotes.filter((note) => {
      if (tagFilter !== null && !note.tags.includes(tagFilter)) return false;
      if (!term) return true;
      return (
        note.title.toLowerCase().includes(term) ||
        note.content.toLowerCase().includes(term) ||
        note.tags.some((t) => t.toLowerCase().includes(term))
      );
    });
  }, [allNotes, search, tagFilter]);

  const selectedNote =
    (noteId ? getDialectNote(noteId) : null) ?? filteredNotes[0] ?? allNotes[0];

  const currentIdx = selectedNote
    ? filteredNotes.findIndex((n) => n.id === selectedNote.id)
    : -1;
  const prevNote = currentIdx > 0 ? filteredNotes[currentIdx - 1] : undefined;
  const nextNote =
    currentIdx >= 0 && currentIdx < filteredNotes.length - 1
      ? filteredNotes[currentIdx + 1]
      : undefined;

  const toggleIndexPanel = (): void => {
    const panel = indexPanelRef.current;
    if (!panel) {
      setIndexCollapsed((p) => !p);
      return;
    }
    if (panel.isCollapsed()) {
      panel.expand();
      indexCollapsedRef.current = false;
      setIndexCollapsed(false);
    } else {
      panel.collapse();
      indexCollapsedRef.current = true;
      setIndexCollapsed(true);
    }
  };

  const selectNote = (id: string): void => {
    setMobileIndexOpen(false);
    router.push(`/dialect-notes?note=${encodeURIComponent(id)}`);
  };

  const articleBody = selectedNote ? (
    <div className="h-full overflow-y-auto bg-surface-alt/40">
      <article className="mx-auto flex min-h-full max-w-3xl flex-col border-x border-border bg-surface px-5 py-6 sm:px-10 sm:py-8">
        <header className="border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <span className="border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-primary">
              SQLite
            </span>
            <span className="numeric font-mono text-[10.5px] text-muted-dim">
              {currentIdx >= 0
                ? `${currentIdx + 1} / ${filteredNotes.length}`
                : `${filteredNotes.length} notes`}
            </span>
          </div>
          <h1 className="mt-2.5 text-[20px] font-semibold tracking-tight text-foreground">
            {selectedNote.title}
          </h1>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {selectedNote.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                className={cn(
                  "border px-2 py-0.5 font-mono text-[10.5px] transition-colors",
                  tagFilter === tag
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border bg-surface-alt text-muted hover:text-foreground",
                )}
              >
                #{tag}
              </button>
            ))}
          </div>
        </header>

        <div className="mt-5 flex-1">
          <pre className="overflow-x-auto border border-border bg-editor p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground">
            {selectedNote.content}
          </pre>
        </div>

        <footer className="mt-8 flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px]"
            disabled={!prevNote}
            onClick={() => prevNote && selectNote(prevNote.id)}
          >
            <ArrowLeft data-icon="inline-start" />
            Prev note
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px]"
            disabled={!nextNote}
            onClick={() => nextNote && selectNote(nextNote.id)}
          >
            Next note
            <ArrowRight data-icon="inline-end" />
          </Button>
        </footer>
      </article>
    </div>
  ) : (
    <div className="flex flex-1 items-center justify-center p-6">
      <Empty className="max-w-sm">
        <EmptyHeader>
          <EmptyMedia>
            <BookOpen />
          </EmptyMedia>
          <EmptyTitle>No notes matched</EmptyTitle>
          <EmptyDescription>
            Clear the search query or tag filter to view notes.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );

  const indexList = indexCollapsed ? (
    <aside className="flex h-full flex-col items-center bg-surface py-2">
      <button
        type="button"
        onClick={toggleIndexPanel}
        aria-label="Expand notes index"
        className="flex size-7 items-center justify-center text-muted-dim hover:bg-surface-hover hover:text-foreground"
      >
        <PanelRightOpen className="size-3.5" />
      </button>
      <span
        className="mt-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-dim select-none"
        style={{ writingMode: "vertical-rl" }}
      >
        Notes
      </span>
    </aside>
  ) : (
    <aside className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="section-label">
          Notes ({filteredNotes.length})
        </span>
        <button
          type="button"
          onClick={toggleIndexPanel}
          aria-label="Collapse notes index"
          className="hidden size-6 items-center justify-center text-muted-dim hover:bg-surface-hover hover:text-foreground md:flex"
        >
          <PanelRightClose className="size-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border/60">
        {filteredNotes.length === 0 ? (
          <p className="px-3 py-6 text-center text-[11.5px] text-muted-dim">
            No matching notes
          </p>
        ) : (
          filteredNotes.map((note) => {
            const active = selectedNote?.id === note.id;
            return (
              <button
                key={note.id}
                type="button"
                onClick={() => selectNote(note.id)}
                className={cn(
                  "flex w-full flex-col gap-0.5 border-l-2 px-3 py-2 text-left transition-colors",
                  active
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-transparent text-muted hover:bg-surface-hover hover:text-foreground",
                )}
              >
                <span className="truncate text-[12px] font-medium">
                  {note.title}
                </span>
                <span className="truncate font-mono text-[10px] text-muted-dim">
                  {note.tags.map((t) => `#${t}`).join(" ")}
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );

  return (
    <PageShell
      title="Dialect notes"
      subtitle={`${allNotes.length} notes · SQLite syntax reference`}
      breadcrumbs={[
        { label: "Home", href: "/home" },
        { label: "Dialect Notes" },
      ]}
      actions={
        <div className="flex items-center gap-1.5">
          {tagFilter ? (
            <button
              type="button"
              onClick={() => setTagFilter(null)}
              className="flex h-7 items-center gap-1 border border-primary/40 bg-accent px-2 font-mono text-[10.5px] text-accent-foreground"
            >
              <span>#{tagFilter}</span>
              <X className="size-3" />
            </button>
          ) : null}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-dim" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes..."
              className="h-7 w-36 border-border bg-surface-alt pl-7 text-[11.5px] sm:w-48"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px] md:hidden"
            onClick={() => setMobileIndexOpen((p) => !p)}
          >
            <PanelRight data-icon="inline-start" />
            Index
          </Button>
        </div>
      }
      bodyClassName="flex flex-col overflow-hidden"
    >
      <div className="flex min-h-0 flex-1 flex-col md:hidden">
        {mobileIndexOpen ? indexList : articleBody}
      </div>

      <div className="hidden min-h-0 flex-1 md:flex">
        <Group orientation="horizontal" id="notes-split" className="h-full min-h-0">
          <Panel id="note-article" minSize={300}>
            {articleBody}
          </Panel>
          <Separator className="w-px bg-border transition-colors hover:bg-primary/60" />
          <Panel
            id="note-index"
            panelRef={indexPanelRef}
            defaultSize={260}
            minSize={180}
            maxSize={380}
            collapsible
            collapsedSize={32}
            onResize={(size: PanelSize) => {
              const collapsed =
                indexPanelRef.current?.isCollapsed() ?? size.inPixels <= 40;
              if (collapsed !== indexCollapsedRef.current) {
                indexCollapsedRef.current = collapsed;
                setIndexCollapsed(collapsed);
              }
            }}
          >
            {indexList}
          </Panel>
        </Group>
      </div>
    </PageShell>
  );
}
