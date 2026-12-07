"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Group,
  Panel,
  Separator,
  usePanelRef,
  type PanelSize,
} from "react-resizable-panels";
import {
  FolderOpen,
  Network,
  Plus,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import { EditorTabStrip } from "@/components/playground/editor-tab-strip";
import { EmptyEditorState } from "@/components/playground/empty-editor-state";
import { ResultTabs } from "@/components/playground/result-tabs";
import { SchemaPanel } from "@/components/playground/SchemaPanel";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { ToolButton } from "@logixzen/ui/components/playground-dialogs";
import { PlaygroundResultPanel } from "@logixzen/ui/components/result-panel";
import {
  HistoryDialog,
  RunButton,
  SnippetsDialog,
} from "@/components/playground/tool-dialogs";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@logixzen/ui/components/ui/alert-dialog";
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
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useQueryHistoryStore } from "@/stores/useQueryHistoryStore";
import { useQueryFilesStore, type QueryFile } from "@/stores/useQueryFilesStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { errorMessage } from "@logixzen/ui/lib/utils";
import { exportResultHandlers, saveTextFileAs } from "@/lib/save-file";
import { readUiPref, writeUiPref } from "@/lib/native-storage";
import { NoEngineBanner } from "@/components/databases/no-engine-banner";
import { useFontZoom } from "@/hooks/use-font-zoom";
import { dialectLabel } from "@/shared/dialect-sql";
import { tableMapFrom } from "@/lib/sql-editor";
import { filterDatasetsForEngine } from "@/lib/dataset-from-sql";
import { extractStatementPreviews } from "@/shared/sql";

const SCHEMA_COLLAPSED_KEY = "logixzen.schemaPanel.collapsed";
const RESULTS_OPEN_HEIGHT_KEY = "logixzen.resultsPanel.openPct";
const DEFAULT_RESULTS_OPEN_PCT = 58;

function readSavedResultsOpenPct(): number {
  if (typeof window === "undefined") return DEFAULT_RESULTS_OPEN_PCT;
  const raw = Number(readUiPref(RESULTS_OPEN_HEIGHT_KEY));
  if (!Number.isFinite(raw) || raw < 20 || raw > 80) {
    return DEFAULT_RESULTS_OPEN_PCT;
  }
  return raw;
}

const SqlCodeEditor = dynamic(
  () =>
    import("@/components/editor/SqlCodeEditor").then((m) => m.SqlCodeEditor),
  { ssr: false, loading: () => <LoadingSpinner /> },
);

const ErDiagram = dynamic(
  () => import("@/features/schema/er-diagram").then((m) => m.ErDiagram),
  { ssr: false, loading: () => <LoadingSpinner /> },
);

export default function PlaygroundPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <PlaygroundInner />
    </Suspense>
  );
}

function PlaygroundInner(): React.ReactElement {
  const params = useSearchParams();
  const allDatabases = usePackStore((state) => state.databases);
  const schema = useSqlStore((state) => state.schema);
  const isLoading = useSqlStore((state) => state.isLoading);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const activeDataset = useSqlStore((state) => state.getActiveDataset());
  const execute = useSqlStore((state) => state.execute);
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const clearError = useSqlStore((state) => state.clearError);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const lastResult = useSqlStore((state) => state.lastResult);
  const resultVersion = useSqlStore((state) => state.resultVersion);
  const history = useQueryHistoryStore((state) => state.history);
  const addToHistory = useQueryHistoryStore((state) => state.addToHistory);
  const editorFontSize = useProgressStore(
    (state) => state.settings.editorFontSize,
  );
  const setEditorFontSize = useProgressStore(
    (state) => state.setEditorFontSize,
  );
  const resultFontSize = useProgressStore(
    (state) => state.settings.resultFontSize,
  );
  const setResultFontSize = useProgressStore(
    (state) => state.setResultFontSize,
  );

  const files = useQueryFilesStore((state) => state.files);
  const activeId = useQueryFilesStore((state) => state.activeId);
  const setActive = useQueryFilesStore((state) => state.setActive);
  const setContent = useQueryFilesStore((state) => state.setContent);
  const newFile = useQueryFilesStore((state) => state.newFile);
  const duplicateFile = useQueryFilesStore((state) => state.duplicateFile);
  const closeFile = useQueryFilesStore((state) => state.closeFile);
  const closeOtherFiles = useQueryFilesStore((state) => state.closeOtherFiles);
  const closeFilesToRight = useQueryFilesStore(
    (state) => state.closeFilesToRight,
  );
  const closeAllFiles = useQueryFilesStore((state) => state.closeAllFiles);
  const renameFile = useQueryFilesStore((state) => state.renameFile);
  const markSaved = useQueryFilesStore((state) => state.markSaved);
  const openFileTab = useQueryFilesStore((state) => state.openFile);

  const results = useMemo(() => lastResult ?? [], [lastResult]);
  const [resultIndex, setResultIndex] = useState(0);
  const [activeTable, setActiveTable] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [pendingDestructive, setPendingDestructive] = useState<string | null>(
    null,
  );
  const [executedQueries, setExecutedQueries] = useState<string[]>([]);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const savedNoticeTimerRef = useRef<number | null>(null);
  const {
    panelRef: schemaPanelRef,
    collapsed: schemaCollapsed,
    toggle: toggleSchemaRaw,
    handleResize: handleSchemaResize,
  } = usePanelCollapse(SCHEMA_COLLAPSED_KEY);
  const resultsPanelRef = usePanelRef();
  const [resultsCollapsed, setResultsCollapsed] = useState(
    () => results.length === 0,
  );
  const resultsCollapsedRef = useRef(resultsCollapsed);
  const [initialResultsOpenPct] = useState(readSavedResultsOpenPct);
  const savedOpenPctRef = useRef<number>(initialResultsOpenPct);

  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const databases = useMemo(
    () => filterDatasetsForEngine(allDatabases, activeOptionId),
    [allDatabases, activeOptionId],
  );

  const activeFile = useMemo(
    () => files.find((file) => file.id === activeId) ?? files[0] ?? null,
    [files, activeId],
  );
  const sql = activeFile?.content ?? "";

  const editorZoomRef = useFontZoom(editorFontSize, setEditorFontSize);
  const resultZoomRef = useFontZoom(resultFontSize, setResultFontSize);

  const appliedInitialSql = useRef(false);
  useEffect(() => {
    if (appliedInitialSql.current) return;
    const initial = params.get("sql");
    if (initial === null) return;
    if (activeFile === null) {
      appliedInitialSql.current = true;
      newFile(undefined, initial);
      return;
    }
    if (activeFile.content.length === 0) {
      appliedInitialSql.current = true;
      setContent(activeFile.id, initial);
    }
  }, [params, activeFile, setContent, newFile]);

  const expandResultsPanel = useCallback((): void => {
    const panel = resultsPanelRef.current;
    const targetPct = savedOpenPctRef.current;
    if (panel) {
      if (panel.isCollapsed()) panel.expand();
      panel.resize(`${targetPct}%`);
    }
    resultsCollapsedRef.current = false;
    setResultsCollapsed(false);
  }, [resultsPanelRef]);

  const toggleResultsPanel = useCallback((): void => {
    if (activeFile === null) return;
    const panel = resultsPanelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      expandResultsPanel();
    } else {
      panel.collapse();
      resultsCollapsedRef.current = true;
      setResultsCollapsed(true);
    }
  }, [activeFile, resultsPanelRef, expandResultsPanel]);

  const runSqlNow = useCallback(
    async (text: string) => {
      clearError();
      setRunError(null);
      expandResultsPanel();
      setExecutedQueries(extractStatementPreviews(text, activeDialect));
      await execute(text);
      const state = useSqlStore.getState();
      setResultIndex(0);
      const failedStatement = state.lastResult?.find(
        (result) => result.error !== undefined,
      );
      const failure = failedStatement?.error ?? state.error ?? null;
      setRunError(failure);
      addToHistory(text, failure === null);
    },
    [execute, clearError, addToHistory, expandResultsPanel, activeDialect],
  );

  const run = useCallback(async () => {
    if (activeFile === null) return;
    const text = sql.trim();
    if (text.length === 0) return;
    if (/\bDROP\s+(DATABASE|TABLE)\b|\bTRUNCATE\s+(TABLE\s+)?\w/i.test(text)) {
      setPendingDestructive(text);
      return;
    }
    await runSqlNow(text);
  }, [activeFile, sql, runSqlNow]);

  const current = useMemo(
    () => results[resultIndex] ?? null,
    [results, resultIndex],
  );

  const tableMap = useMemo(() => tableMapFrom(schema), [schema]);

  const resultExport = useMemo(
    () => exportResultHandlers("logixzen-result", (msg) => setRunError(msg)),
    [],
  );

  useEffect(
    () => () => {
      if (savedNoticeTimerRef.current !== null) {
        window.clearTimeout(savedNoticeTimerRef.current);
      }
    },
    [],
  );

  const exportSqlFile = useCallback(
    async (targetFile?: QueryFile) => {
      const target = targetFile ?? activeFile;
      if (!target || target.content.trim().length === 0) return;
      try {
        const savedPath = await saveTextFileAs(
          target.filePath ?? target.name,
          target.content,
          [{ name: "SQL", extensions: ["sql"] }],
        );
        if (savedPath !== null) {
          const savedName = savedPath.split(/[\\/]/).pop() ?? target.name;
          markSaved(target.id, savedPath, savedName);
          setSavedNotice(savedName);
          if (savedNoticeTimerRef.current !== null) {
            window.clearTimeout(savedNoticeTimerRef.current);
          }
          savedNoticeTimerRef.current = window.setTimeout(() => {
            savedNoticeTimerRef.current = null;
            setSavedNotice(null);
          }, 1600);
        }
      } catch (error) {
        setRunError(errorMessage(error));
      }
    },
    [activeFile, markSaved],
  );

  const openSqlFile = useCallback(async () => {
    try {
      const path = await window.logixzen?.dialog.openFile({
        title: "Open SQL file",
        filters: [{ name: "SQL", extensions: ["sql", "txt"] }],
      });
      if (path === null || path === undefined) return;
      const content = await window.logixzen?.files.readText(path);
      if (typeof content !== "string") return;
      const name = path.split(/[\\/]/).pop() ?? "query.sql";
      openFileTab(name, content, path);
    } catch (error) {
      setRunError(errorMessage(error));
    }
  }, [openFileTab]);

  const toggleSchemaPanel = useCallback((): void => {
    if (activeFile === null) return;
    toggleSchemaRaw();
  }, [activeFile, toggleSchemaRaw]);

  const keydownHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keydownHandlerRef.current = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setDiagramOpen(false);
        setHistoryOpen(false);
        setSnippetsOpen(false);
        setAssistantOpen(false);
        setPendingDestructive(null);
        return;
      }
      if (event.key === "F5") {
        event.preventDefault();
        void run();
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === "s") {
        event.preventDefault();
        setSnippetsOpen((prev) => !prev);
        return;
      }
      if (key === "s") {
        event.preventDefault();
        void exportSqlFile();
      } else if (key === "n") {
        event.preventDefault();
        newFile();
      } else if (key === "w") {
        event.preventDefault();
        if (activeFile) closeFile(activeFile.id);
      } else if (key === "o") {
        event.preventDefault();
        void openSqlFile();
      } else if (key === "h") {
        event.preventDefault();
        setHistoryOpen((prev) => !prev);
      } else if (key === "j" && !event.shiftKey) {
        event.preventDefault();
        toggleResultsPanel();
      } else if (key === "b" && !event.shiftKey) {
        event.preventDefault();
        toggleSchemaPanel();
      } else if (key === "d" && !event.shiftKey) {
        if (schema.length > 0) {
          event.preventDefault();
          setDiagramOpen((prev) => !prev);
        }
      }
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      keydownHandlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const pickHistoryOrSnippet = useCallback(
    (picked: string) => {
      if (activeFile) {
        setContent(activeFile.id, picked);
      } else {
        newFile(undefined, picked);
      }
    },
    [activeFile, setContent, newFile],
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background">
      <header className="flex shrink-0 flex-col border-b border-border bg-surface lg:grid lg:h-10 lg:grid-cols-[minmax(0,1fr)_auto]">
        <EditorTabStrip
          files={files}
          activeId={activeFile?.id ?? null}
          savedNotice={savedNotice}
          onSelect={setActive}
          onClose={closeFile}
          onRename={renameFile}
          onExport={(file) => void exportSqlFile(file)}
          onDuplicate={(id) => {
            duplicateFile(id);
          }}
          onCloseOthers={closeOtherFiles}
          onCloseToRight={closeFilesToRight}
          onCloseAll={closeAllFiles}
        />

        <div className="flex min-w-0 flex-wrap items-center gap-1 border-t border-border bg-surface px-2 py-1 lg:flex-nowrap lg:border-l lg:border-t-0 lg:py-0">
          <RunButton
            onClick={() => void run()}
            isLoading={isLoading}
            disabled={activeFile === null || sql.trim().length === 0}
          />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => newFile()}
                aria-label="New query file"
                className="h-7 shrink-0 border-border px-2 text-[11px] font-medium"
              >
                <Plus data-icon="inline-start" />
                New
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              New query file
              <kbd className="ml-1.5 border border-background/25 px-1 py-px font-mono text-[9px] text-background/85">
                Ctrl+N
              </kbd>
            </TooltipContent>
          </Tooltip>

          <span className="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />

          {activeOptionId ? (
            <div
              className="flex h-7 shrink-0 items-center gap-1.5 border border-border bg-surface-alt px-2 text-[11px] font-medium text-foreground"
              title="Active SQL engine (change in Engines)"
            >
              <span className="size-1.5 shrink-0 bg-success" />
              <span className="truncate">{activeEngineName ?? "Engine"}</span>
            </div>
          ) : (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 shrink-0 border-destructive/40 px-2 text-[11px] text-destructive"
            >
              <Link href="/setup">Install Engine</Link>
            </Button>
          )}

          <Select
            value={activeDatasetId ?? ""}
            onValueChange={(value) => {
              void activateDataset(value);
            }}
          >
            <SelectTrigger
              size="sm"
              className="h-7 min-w-[100px] flex-1 max-w-[180px] border-border px-2 text-[11px]"
              aria-label="Active learning database"
            >
              <SelectValue placeholder="Database" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {databases.length === 0 ? (
                  <div className="px-2 py-1.5 text-[11.5px] text-muted-dim">
                    No databases for this engine
                  </div>
                ) : null}
                {databases.map((dataset) => (
                  <SelectItem key={dataset.id} value={dataset.id}>
                    {dataset.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <ToolButton
              label="ER diagram"
              shortcut="Ctrl+D"
              disabled={schema.length === 0}
              onClick={() => setDiagramOpen(true)}
            >
              <Network className="size-3.5" />
            </ToolButton>

            <HistoryDialog
              open={historyOpen}
              onOpenChange={setHistoryOpen}
              onPick={pickHistoryOrSnippet}
            />

            <SnippetsDialog
              sql={sql}
              open={snippetsOpen}
              onOpenChange={setSnippetsOpen}
              onPick={pickHistoryOrSnippet}
            />

            <ToolButton
              label="Open .sql file"
              shortcut="Ctrl+O"
              onClick={() => void openSqlFile()}
            >
              <FolderOpen className="size-3.5" />
            </ToolButton>

            <AddonAssistantControl
              open={assistantOpen}
              onToggle={() => setAssistantOpen((prev) => !prev)}
            />
          </div>
        </div>
      </header>

      <NoEngineBanner />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeFile === null ? (
            <EmptyEditorState
              onNew={() => newFile()}
              onOpen={() => void openSqlFile()}
            />
          ) : (
            <div className="flex h-full min-h-0 min-w-0 w-full overflow-hidden">
            <Group
              id="playground-horizontal"
              defaultLayout={{ editor: 72, schema: 28 }}
              className="min-h-0 min-w-0 flex-1"
            >
              <Panel id="editor" defaultSize="72%" minSize="40%" className="min-w-0">
                <Group
                  id="playground-vertical"
                  orientation="vertical"
                  className="min-h-0 min-w-0 flex-1"
                >
                  <Panel id="query" minSize="20%" className="min-w-0">
                    <div
                      ref={editorZoomRef}
                      className="h-full min-h-0 min-w-0 w-full overflow-hidden bg-editor"
                    >
                      <SqlCodeEditor
                        value={sql}
                        onChange={(value) => setContent(activeFile.id, value)}
                        onRun={() => void run()}
                        dialect={activeDialect}
                        fontSize={editorFontSize}
                        tables={tableMap}
                        placeholder={`Type a ${dialectLabel(activeDialect)} statement…`}
                        minHeight="100%"
                      />
                    </div>
                  </Panel>
                  <Separator className="h-px bg-border transition-colors hover:bg-primary/60" />
                  <Panel
                    id="results"
                    panelRef={resultsPanelRef}
                    defaultSize={
                      resultsCollapsed ? 32 : `${initialResultsOpenPct}%`
                    }
                    minSize={130}
                    maxSize="80%"
                    collapsible
                    collapsedSize={32}
                    className="min-w-0"
                    onResize={(size: PanelSize) => {
                      const collapsed =
                        resultsPanelRef.current?.isCollapsed() ??
                        size.inPixels <= 40;
                      if (
                        !collapsed &&
                        size.inPixels > 60 &&
                        size.asPercentage >= 20
                      ) {
                        const rounded =
                          Math.round(size.asPercentage * 10) / 10;
                        savedOpenPctRef.current = rounded;
                        writeUiPref(RESULTS_OPEN_HEIGHT_KEY, String(rounded));
                      }
                      if (collapsed !== resultsCollapsedRef.current) {
                        resultsCollapsedRef.current = collapsed;
                        setResultsCollapsed(collapsed);
                      }
                    }}
                  >
                    <div
                      ref={resultZoomRef}
                      className="flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden bg-surface"
                    >
                      {results.length > 1 && !resultsCollapsed ? (
                        <ResultTabs
                          results={results}
                          queries={executedQueries}
                          index={resultIndex}
                          onSelect={setResultIndex}
                        />
                      ) : null}
                      <PlaygroundResultPanel
                        key={`${resultVersion}:${resultIndex}`}
                        result={current}
                        error={
                          current?.error ??
                          (results.length === 0
                            ? (runError ?? undefined)
                            : undefined)
                        }
                        isLoading={isLoading}
                        fontSize={resultFontSize}
                        collapsed={resultsCollapsed}
                        collapseShortcut="Ctrl+J"
                        onToggleCollapse={toggleResultsPanel}
                        onExportCsv={() => current && resultExport.onExportCsv(current)}
                        onExportJson={() => current && resultExport.onExportJson(current)}
                        onCopy={() => current && resultExport.onCopy(current)}
                      />
                    </div>
                  </Panel>
                </Group>
              </Panel>
              <Separator className="w-px bg-border transition-colors hover:bg-primary/60" />
              <Panel
                id="schema"
                defaultSize={schemaCollapsed ? "32px" : "28%"}
                minSize="14%"
                collapsible
                collapsedSize="32px"
                panelRef={schemaPanelRef}
                onResize={handleSchemaResize}
                className="min-w-0"
              >
                <SchemaPanel
                  tables={schema}
                  activeTable={activeTable}
                  onSelectTable={setActiveTable}
                  collapsed={schemaCollapsed}
                  onToggleCollapsed={toggleSchemaPanel}
                />
              </Panel>
            </Group>
          </div>
          )}
        </div>
        <ContextualAssistantDrawer
          context={{
            page: "editor",
            open: assistantOpen,
            onClose: () => setAssistantOpen(false),
            dialect: activeDialect,
            engineName: activeEngineName,
            databaseName: activeDataset?.name ?? activeDatasetId ?? null,
            getSchemaSummary: () => schema,
            applySql: (nextSql, mode = "replace") => {
              if (mode === "new-tab" || activeFile === null) {
                newFile(undefined, nextSql);
              } else if (mode === "insert") {
                const updated = sql.trim()
                  ? `${sql.trimEnd()}\n\n${nextSql}`
                  : nextSql;
                setContent(activeFile.id, updated);
              } else {
                setContent(activeFile.id, nextSql);
              }
            },
            runSqlInWorkspace: (nextSql) => {
              if (activeFile !== null) {
                setContent(activeFile.id, nextSql);
              } else {
                newFile(undefined, nextSql);
              }
              if (
                /\bDROP\s+(DATABASE|TABLE)\b|\bTRUNCATE\s+(TABLE\s+)?\w/i.test(
                  nextSql,
                )
              ) {
                setPendingDestructive(nextSql);
              } else {
                void runSqlNow(nextSql);
              }
            },
            editor: {
              fileName: activeFile?.name ?? "untitled.sql",
              sql,
              lastError: current?.error ?? runError,
              recentQueries: () => history.slice(0, 20).map((item) => item.query),
            },
          }}
        />
      </div>

      <AlertDialog
        open={pendingDestructive !== null}
        onOpenChange={(open) => !open && setPendingDestructive(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run destructive statement?</AlertDialogTitle>
            <AlertDialogDescription>
              This script contains DROP or TRUNCATE. Data or structures it
              targets will be permanently removed from the active database.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const text = pendingDestructive;
                setPendingDestructive(null);
                if (text !== null) void runSqlNow(text);
              }}
            >
              Run anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={diagramOpen} onOpenChange={setDiagramOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[88vh] w-[94vw] max-w-[1500px] flex-col gap-0 overflow-hidden p-0"
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <DialogTitle className="truncate text-[13px] font-semibold">
                {activeDataset?.name ?? "Schema"} — ER diagram
              </DialogTitle>
              <span className="numeric shrink-0 text-[10.5px] text-muted-dim">
                {schema.length} {schema.length === 1 ? "table" : "tables"}
              </span>
            </div>
            <DialogClose asChild>
              <Button variant="ghost" size="sm">
                Close
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">
            Entity relationship diagram
          </DialogDescription>
          <div className="min-h-0 flex-1">
            <ErDiagram
              tables={schema}
              highlightTable={activeTable}
              onTableClick={(table) => setActiveTable(table)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
