"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Group,
  Panel,
  Separator,
  usePanelRef,
  type PanelSize,
} from "react-resizable-panels";
import { Database, Eraser, PanelRight } from "lucide-react";
import type { Dataset } from "@logixzen/shared/content";
import {
  HistoryDialog,
  RunButton,
  SnippetsDialog,
} from "@logixzen/ui/components/playground-dialogs";
import { PlaygroundResultPanel } from "@logixzen/ui/components/result-panel";
import { SchemaPanel } from "@logixzen/ui/components/schema-panel";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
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
import { cn } from "@logixzen/ui/lib/utils";
import { SqlEditor } from "@/components/editor/SqlEditor";
import SchemaDiagram from "@/components/schema/SchemaDiagram";
import { downloadFile, exportToCsv, exportToJson } from "@/lib/exportUtils";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePlaygroundStore } from "@/stores/usePlaygroundStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useQueryHistoryStore } from "@/stores/useQueryHistoryStore";
import { inferRelations } from "@/stores/useSchemaStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";

interface PlaygroundLayoutProps {
  initialSql?: string;
  onInit: () => Promise<void>;
  datasets: Dataset[];
  selectedDatasetId: string;
  onSelectDataset: (id: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  isInitialized: boolean;
}

export default function PlaygroundLayout({
  initialSql,
  onInit,
  datasets,
  selectedDatasetId,
  onSelectDataset,
  isLoading,
  error,
  isInitialized,
}: PlaygroundLayoutProps): React.ReactElement {
  const [schemaCollapsed, setSchemaCollapsed] = useState(false);
  const [resultsCollapsed, setResultsCollapsed] = useState(false);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"editor" | "schema">("editor");
  const [resultIndex, setResultIndex] = useState(0);

  const resultsPanelRef = usePanelRef();
  const schemaPanelRef = usePanelRef();
  const initializedRef = useRef(false);

  const sql = usePlaygroundStore((s) => s.sql);
  const setSql = usePlaygroundStore((s) => s.setSql);
  const lastResult = usePlaygroundStore((s) => s.results);
  const activeTable = usePlaygroundStore((s) => s.activeTable);
  const setActiveTable = usePlaygroundStore((s) => s.setActiveTable);
  const runQuery = usePlaygroundStore((s) => s.runQuery);
  const reset = usePlaygroundStore((s) => s.reset);
  const isRunning = usePlaygroundStore((s) => s.isRunning);
  const playgroundError = usePlaygroundStore((s) => s.error);

  const history = useQueryHistoryStore((s) => s.history);
  const addToHistory = useQueryHistoryStore((s) => s.addToHistory);
  const clearHistory = useQueryHistoryStore((s) => s.clearHistory);

  const snippets = useSnippetsStore((s) => s.snippets);
  const addSnippet = useSnippetsStore((s) => s.addSnippet);
  const updateSnippet = useSnippetsStore((s) => s.updateSnippet);
  const removeSnippet = useSnippetsStore((s) => s.removeSnippet);

  const rawSchema = useSqlStore((s) => s.schema);
  const schema = useMemo(() => rawSchema ?? [], [rawSchema]);
  const editorFontSize = useProgressStore((s) => s.settings.editorFontSize);

  useEffect(() => {
    if (initialSql) {
      setSql(initialSql);
    }
  }, [initialSql, setSql]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void onInit();
  }, [onInit]);

  const handleRun = useCallback(async () => {
    if (!sql.trim()) return;
    await runQuery();
    setResultIndex(0);
    const panel = resultsPanelRef.current;
    if (panel?.isCollapsed()) {
      panel.expand();
      setResultsCollapsed(false);
    }
    const { results } = usePlaygroundStore.getState();
    if (results[0]) {
      addToHistory(sql, !results[0].error);
    }
  }, [sql, runQuery, addToHistory, resultsPanelRef]);

  const handleClear = (): void => {
    setSql("");
    reset();
  };

  const handleAddSnippet = useCallback(
    (title: string, content: string) => {
      const now = Date.now();
      addSnippet({
        id: `snippet-${now}`,
        title,
        sql: content,
        createdAt: now,
        updatedAt: now,
      });
    },
    [addSnippet],
  );

  const toggleResultsPanel = useCallback((): void => {
    const panel = resultsPanelRef.current;
    if (!panel) return;
    if (resultsCollapsed) panel.expand();
    else panel.collapse();
  }, [resultsPanelRef, resultsCollapsed]);

  const toggleSchemaPanel = useCallback((): void => {
    const panel = schemaPanelRef.current;
    if (!panel) return;
    if (schemaCollapsed) panel.expand();
    else panel.collapse();
  }, [schemaPanelRef, schemaCollapsed]);

  const relations = useMemo(() => inferRelations(schema), [schema]);

  const safeIndex =
    lastResult.length > 0 && resultIndex < lastResult.length ? resultIndex : 0;
  const currentResult = lastResult[safeIndex] ?? null;
  const activeError =
    currentResult?.error ??
    (lastResult.length === 0 ? (playgroundError ?? error ?? undefined) : undefined);

  const mappedDatabases = useMemo(
    () =>
      datasets.map((d) => ({
        id: d.id,
        name: d.name,
        compatible: true,
      })),
    [datasets],
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-2 py-1 md:grid md:h-10 md:grid-cols-[minmax(0,7fr)_minmax(max-content,3fr)] md:gap-0 md:p-0">
        <div className="flex min-w-0 items-center justify-between gap-2 bg-surface-alt/55 px-2 py-1 md:py-0">
          <div className="flex h-7 items-center gap-1.5 border border-border bg-surface px-2.5 text-foreground shadow-[inset_0_2px_0_0_var(--primary)]">
            <Database className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-[11.5px] font-medium">
              playground.sql
            </span>
          </div>

          <div className="flex items-center gap-1 md:hidden">
            {(["editor", "schema"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMobilePane(tab)}
                className={cn(
                  "h-6 border px-2 text-[11px] capitalize",
                  mobilePane === tab
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-border text-muted-dim",
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1 border-border bg-surface px-2 md:flex-nowrap md:border-l">
          <RunButton
            onClick={() => void handleRun()}
            isLoading={isLoading || isRunning}
            disabled={!isInitialized || sql.trim().length === 0}
          />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClear}
                className="h-7 shrink-0 border-border px-2 text-[11px] font-medium"
              >
                <Eraser data-icon="inline-start" />
                Clear
              </Button>
            </TooltipTrigger>
            <TooltipContent>Clear query and results</TooltipContent>
          </Tooltip>

          <span className="mx-0.5 hidden h-4 w-px shrink-0 bg-border sm:inline-block" aria-hidden="true" />

          {datasets.length > 0 ? (
            <Select
              value={selectedDatasetId}
              onValueChange={(value) => void onSelectDataset(value)}
            >
              <SelectTrigger
                size="sm"
                className="h-7 min-w-[92px] max-w-[140px] border-border px-1.5 text-[11px]"
                aria-label="Active dataset"
              >
                <SelectValue placeholder="Database" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {datasets.map((dataset) => (
                    <SelectItem key={dataset.id} value={dataset.id}>
                      {dataset.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <span className="hidden h-7 items-center border border-border bg-surface-alt px-2 font-mono text-[10px] uppercase tracking-wider text-muted sm:inline-flex">
              SQLite WASM
            </span>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="ER diagram"
                  disabled={schema.length === 0}
                  onClick={() => setDiagramOpen(true)}
                >
                  <DiagramIcon />
                </Button>
              </TooltipTrigger>
              <TooltipContent>ER diagram</TooltipContent>
            </Tooltip>

            <HistoryDialog
              history={history}
              onClear={clearHistory}
              onPick={(picked) => setSql(picked)}
            />
            <SnippetsDialog
              sql={sql}
              snippets={snippets.map((s) => ({
                id: s.id,
                title: s.title,
                sql: s.sql,
              }))}
              onSave={handleAddSnippet}
              onCreate={handleAddSnippet}
              onRename={(id, title) => updateSnippet(id, { title })}
              onDelete={removeSnippet}
              onPick={(picked) => setSql(picked)}
            />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Toggle schema panel"
                  onClick={toggleSchemaPanel}
                  className="hidden md:inline-flex"
                >
                  <PanelRight className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Toggle schema panel</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="hidden h-full min-h-0 md:flex">
          <Group
            id="web-playground-horizontal"
            defaultLayout={{ editor: 72, schema: 28 }}
            className="h-full min-h-0"
          >
            <Panel id="editor" defaultSize="72%" minSize="40%">
              <Group
                id="web-playground-vertical"
                orientation="vertical"
                className="h-full min-h-0"
              >
                <Panel id="query" minSize="20%">
                  <div className="h-full min-h-0 overflow-hidden bg-editor">
                    <SqlEditor
                      value={sql}
                      onChange={(v) => setSql(v ?? "")}
                      onRun={() => void handleRun()}
                    />
                  </div>
                </Panel>
                <Separator className="h-px bg-border transition-colors hover:bg-primary/60" />
                <Panel
                  id="results"
                  panelRef={resultsPanelRef}
                  defaultSize="52%"
                  minSize={130}
                  maxSize="80%"
                  collapsible
                  collapsedSize={32}
                  onResize={(size: PanelSize) => {
                    const collapsed =
                      resultsPanelRef.current?.isCollapsed() ??
                      size.inPixels <= 40;
                    setResultsCollapsed(collapsed);
                  }}
                >
                  <div className="flex h-full min-h-0 flex-col bg-surface">
                    {lastResult.length > 1 && !resultsCollapsed ? (
                      <div className="flex h-7 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-surface-alt px-2">
                        {lastResult.map((res, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setResultIndex(idx)}
                            className={cn(
                              "flex h-5 items-center gap-1.5 border px-2 font-mono text-[10px]",
                              idx === safeIndex
                                ? "border-primary/40 bg-accent text-accent-foreground"
                                : "border-transparent text-muted-dim hover:text-foreground",
                            )}
                          >
                            <span>Result {idx + 1}</span>
                            {res.error ? (
                              <span className="size-1.5 bg-error" />
                            ) : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <PlaygroundResultPanel
                      result={currentResult}
                      error={activeError}
                      isLoading={isLoading || isRunning}
                      fontSize={editorFontSize}
                      collapsed={resultsCollapsed}
                      onToggleCollapse={toggleResultsPanel}
                      onCopy={(r) => {
                        void navigator.clipboard.writeText(exportToCsv(r));
                      }}
                      onExportCsv={(r) =>
                        downloadFile(exportToCsv(r), "results.csv")
                      }
                      onExportJson={(r) =>
                        downloadFile(exportToJson(r), "results.json")
                      }
                    />
                  </div>
                </Panel>
              </Group>
            </Panel>

            <Separator className="w-px bg-border transition-colors hover:bg-primary/60" />

            <Panel
              id="schema"
              panelRef={schemaPanelRef}
              defaultSize="28%"
              minSize="16%"
              collapsible
              collapsedSize="4%"
              onResize={(size: PanelSize) => {
                const collapsed =
                  schemaPanelRef.current?.isCollapsed() ??
                  size.inPixels <= 44;
                setSchemaCollapsed(collapsed);
              }}
            >
              <SchemaPanel
                tables={schema}
                activeTable={activeTable ?? null}
                onSelectTable={(name) => {
                  setActiveTable(name);
                  if (!sql.trim()) setSql(`SELECT * FROM "${name}" LIMIT 25;`);
                }}
                databases={mappedDatabases}
                activeDatasetId={selectedDatasetId}
                onSelectDatabase={(datasetId) => void onSelectDataset(datasetId)}
                collapsed={schemaCollapsed}
                onToggleCollapsed={toggleSchemaPanel}
              />
            </Panel>
          </Group>
        </div>

        <div className="flex h-full min-h-0 flex-col md:hidden">
          {mobilePane === "schema" ? (
            <SchemaPanel
              tables={schema}
              activeTable={activeTable ?? null}
              onSelectTable={(name) => {
                setActiveTable(name);
                if (!sql.trim()) setSql(`SELECT * FROM "${name}" LIMIT 25;`);
                setMobilePane("editor");
              }}
              databases={mappedDatabases}
              activeDatasetId={selectedDatasetId}
              onSelectDatabase={(datasetId) => void onSelectDataset(datasetId)}
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-44 flex-1 border-b border-border bg-editor">
                <SqlEditor
                  value={sql}
                  onChange={(v) => setSql(v ?? "")}
                  onRun={() => void handleRun()}
                />
              </div>
              <div className="min-h-44 flex-1 overflow-hidden">
                <PlaygroundResultPanel
                  result={currentResult}
                  error={activeError}
                  isLoading={isLoading || isRunning}
                  fontSize={editorFontSize}
                  onCopy={(r) => {
                    void navigator.clipboard.writeText(exportToCsv(r));
                  }}
                  onExportCsv={(r) =>
                    downloadFile(exportToCsv(r), "results.csv")
                  }
                  onExportJson={(r) =>
                    downloadFile(exportToJson(r), "results.json")
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog open={diagramOpen} onOpenChange={setDiagramOpen}>
        <DialogContent
          className="flex h-[82vh] max-w-5xl flex-col gap-0 p-0"
          showCloseButton={false}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-border bg-surface-alt px-4 py-2.5">
            <div>
              <DialogTitle className="text-[13px]">ER diagram</DialogTitle>
              <DialogDescription className="text-[11px]">
                {schema.length} tables · {relations.length} inferred relations
              </DialogDescription>
            </div>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="xs">
                Close
              </Button>
            </DialogClose>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <SchemaDiagram tables={schema} relations={relations} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DiagramIcon(): React.ReactElement {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1.5"
        width="5"
        height="11"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <rect
        x="8"
        y="1.5"
        width="5"
        height="5"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <rect
        x="8"
        y="7.5"
        width="5"
        height="5"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path d="M6 4h2M6 10h2" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}
