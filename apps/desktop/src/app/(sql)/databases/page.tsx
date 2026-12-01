"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type { EngineDialect } from "@/shared/engines";
import type { TableInfo } from "@/shared/desktop-api";
import { SchemaPanel } from "@/components/playground/SchemaPanel";
import { InsertRowDialog } from "@/components/databases/insert-row-dialog";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { isDatasetForEngine } from "@/lib/dataset-from-sql";
import {
  buildBrowseQuery,
  buildCountQuery,
  buildDeleteRowsQuery,
  buildUpdateCellQuery,
  quoteIdent,
  serializeRowsToCsv,
} from "@/lib/studio-sql";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { useQueryFilesStore } from "@/stores/useQueryFilesStore";
import { PageShell } from "@logixzen/ui/components/page-header";
import {
  StudioDataGrid,
  type StudioCellSelection,
  type StudioGridColumn,
  type StudioGridSort,
} from "@logixzen/ui/components/studio-data-grid";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import { Checkbox } from "@logixzen/ui/components/ui/checkbox";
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
import { Input } from "@logixzen/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";

type StudioView = "data" | "structure";

const DATABASES_SIDEBAR_KEY = "logixzen.databasesPanel.collapsed";

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function DatabasesPage(): React.ReactElement {
  const router = useRouter();
  const databases = usePackStore((state) => state.databases);

  const schema = useSqlStore((state) => state.schema);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const dropDatabase = useSqlStore((state) => state.dropDatabase);
  const refreshSchema = useSqlStore((state) => state.refreshSchema);
  const autoConnect = useSqlStore((state) => state.autoConnect);
  const newQueryFile = useQueryFilesStore((state) => state.newFile);

  const {
    panelRef: sidebarRef,
    collapsed: sidebarCollapsed,
    toggle: toggleSidebar,
    handleResize: handleSidebarResize,
  } = usePanelCollapse(DATABASES_SIDEBAR_KEY);

  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [view, setView] = useState<StudioView>("data");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<StudioGridSort | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filterColumn, setFilterColumn] = useState("__all__");

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [selectedCell, setSelectedCell] = useState<StudioCellSelection | null>(
    null,
  );
  const [insertOpen, setInsertOpen] = useState(false);

  const activeDataset = useMemo(
    () =>
      databases.find(
        (item) =>
          item.id === activeDatasetId &&
          isDatasetForEngine(item, activeOptionId),
      ) ?? null,
    [databases, activeDatasetId, activeOptionId],
  );

  const activeTables = useMemo<TableInfo[]>(() => {
    if (isInitialized && activeDatasetId !== null) return schema;
    return [];
  }, [isInitialized, activeDatasetId, schema]);

  const resolvedTable = useMemo<TableInfo | null>(() => {
    if (activeTables.length === 0) return null;
    if (selectedTable) {
      const found = activeTables.find((t) => t.name === selectedTable);
      if (found) return found;
    }
    return activeTables[0] ?? null;
  }, [activeTables, selectedTable]);

  const resetTableControls = useCallback((): void => {
    setPage(1);
    setSort(null);
    setSearchInput("");
    setAppliedSearch("");
    setFilterColumn("__all__");
    setSelectedRows(new Set());
    setSelectedCell(null);
    setGridError(null);
  }, []);

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadTableData = useCallback((): void => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const bridge = window.logixzen?.database;
    if (!bridge || !engineInstalled || !resolvedTable || activeDatasetId === null) {
      Promise.resolve().then(() => {
        if (!active) return;
        setRows([]);
        setTotalRows(0);
        setGridLoading(false);
      });
      return () => {
        active = false;
      };
    }

    const offset = (page - 1) * pageSize;
    const countSql = buildCountQuery(
      resolvedTable,
      activeDialect,
      appliedSearch,
      filterColumn,
    );
    const dataSql = buildBrowseQuery({
      table: resolvedTable,
      dialect: activeDialect,
      limit: pageSize,
      offset,
      sort,
      searchTerm: appliedSearch,
      filterColumn,
    });

    Promise.resolve()
      .then(async () => {
        if (!active) return;
        setGridLoading(true);
        setGridError(null);
        const countRes = await bridge.execute(countSql);
        if (!active) return;
        const countErr = countRes.find((item) => item.error !== undefined)?.error;
        if (countErr) {
          setGridError(countErr);
          setRows([]);
          setTotalRows(0);
          return;
        }
        const firstRow = countRes[0]?.rows[0];
        const nextTotal =
          firstRow !== undefined
            ? Number(
                firstRow.total ??
                  firstRow.TOTAL ??
                  Object.values(firstRow)[0] ??
                  0,
              )
            : 0;

        const dataRes = await bridge.execute(dataSql);
        if (!active) return;
        const dataErr = dataRes.find((item) => item.error !== undefined)?.error;
        if (dataErr) {
          setGridError(dataErr);
          setRows([]);
          setTotalRows(Number.isFinite(nextTotal) ? nextTotal : 0);
          return;
        }

        setTotalRows(Number.isFinite(nextTotal) ? nextTotal : 0);
        setRows(dataRes[0]?.rows ?? []);
        setSelectedRows(new Set());
        setSelectedCell(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setGridError(caught instanceof Error ? caught.message : String(caught));
        setRows([]);
      })
      .finally(() => {
        if (active) setGridLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    engineInstalled,
    activeDatasetId,
    resolvedTable,
    activeDialect,
    page,
    pageSize,
    sort,
    appliedSearch,
    filterColumn,
    refreshTick,
  ]);

  const handleSelectDatabase = async (datasetId: string): Promise<void> => {
    await activateDataset(datasetId);
    setSelectedTable(null);
    resetTableControls();
  };

  const handleToggleSort = (column: string): void => {
    setPage(1);
    setSort((prev) => {
      if (prev === null || prev.column !== column) {
        return { column, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { column, direction: "desc" };
      }
      return null;
    });
  };

  const handleToggleRow = (rowIndex: number): void => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleToggleAllRows = (): void => {
    setSelectedRows((prev) => {
      if (rows.length > 0 && rows.every((_, index) => prev.has(index))) {
        return new Set();
      }
      return new Set(rows.map((_, index) => index));
    });
  };

  const handleDeleteSelectedRows = async (): Promise<void> => {
    if (!resolvedTable || selectedRows.size === 0) return;
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    const pickedRows = rows.filter((_, index) => selectedRows.has(index));
    const deleteSql = buildDeleteRowsQuery(resolvedTable, pickedRows, activeDialect);
    if (!deleteSql) return;
    setGridError(null);
    const res = await bridge.execute(deleteSql);
    const failed = res.find((item) => item.error !== undefined)?.error;
    if (failed) {
      setGridError(failed);
      return;
    }
    reloadTableData();
  };

  const handleOpenInEditor = (): void => {
    if (!resolvedTable) return;
    const tableSql = `SELECT * FROM ${quoteIdent(resolvedTable.name, activeDialect)};`;
    newQueryFile(`${resolvedTable.name}.sql`, tableSql);
    router.push("/playground");
  };

  const gridColumns = useMemo<StudioGridColumn[]>(() => {
    if (!resolvedTable) return [];
    const fkMap = new Map(
      resolvedTable.foreignKeys.map((fk) => [
        fk.from,
        { table: fk.table, to: fk.to },
      ]),
    );
    return resolvedTable.columns.map((col) => ({
      name: col.name,
      type: col.type,
      primaryKey: col.primaryKey,
      notNull: col.notNull,
      foreignKey: fkMap.get(col.name) ?? null,
    }));
  }, [resolvedTable]);

  const activeCellRow =
    selectedCell !== null ? (rows[selectedCell.rowIndex] ?? null) : null;
  const activeCellColMeta =
    selectedCell !== null && resolvedTable
      ? resolvedTable.columns.find((col) => col.name === selectedCell.column) ?? null
      : null;

  return (
    <PageShell
      title="Databases"
      subtitle={
        activeDataset
          ? `${activeDataset.name} · ${activeEngineName} · ${activeTables.length} tables`
          : engineInstalled
            ? `${activeEngineName} · ${databases.length} databases`
            : "Browse created databases, inspect tables and explore live rows"
      }
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={gridLoading}
            onClick={() => {
              void autoConnect();
              reloadTableData();
            }}
          >
            <RefreshCw data-icon="inline-start" className={gridLoading ? "animate-spin" : ""} />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/engines">
              <Server data-icon="inline-start" />
              Engines
            </Link>
          </Button>
          {activeDataset ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 data-icon="inline-start" />
                  Drop database
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Drop database {activeDataset.name}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Deletes {activeDataset.name} and removes all of its tables
                    and rows from {activeEngineName}.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => {
                      void dropDatabase(activeDataset.id);
                      setSelectedTable(null);
                      resetTableControls();
                    }}
                  >
                    Drop database
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
          <Button asChild size="sm">
            <Link href="/playground">
              <Plus data-icon="inline-start" />
              New database
            </Link>
          </Button>
        </div>
      }
      bodyClassName="overflow-hidden"
    >
      <div className="flex h-full min-h-0 flex-col">
        <Group orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel
            panelRef={sidebarRef}
            defaultSize={sidebarCollapsed ? 32 : 264}
            minSize={180}
            maxSize={380}
            collapsible
            collapsedSize={32}
            onResize={handleSidebarResize}
          >
            <SchemaPanel
              side="left"
              showColumns={false}
              tables={activeTables}
              activeTable={resolvedTable?.name ?? null}
              onSelectTable={(name) => {
                setSelectedTable(name);
                resetTableControls();
              }}
              collapsed={sidebarCollapsed}
              onToggleCollapsed={toggleSidebar}
              databases={databases}
              activeDatasetId={activeDatasetId}
              activeOptionId={activeOptionId}
              onSelectDatabase={(datasetId) =>
                void handleSelectDatabase(datasetId)
              }
            />
          </ResizablePanel>

          <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

          <ResizablePanel minSize={320}>
            {!engineInstalled ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Server className="size-8 text-muted-dim" />
                <div className="flex flex-col gap-1">
                  <p className="text-[13px] font-medium">No SQL engine installed</p>
                  <p className="max-w-sm text-[11.5px] text-muted-dim">
                    Install SQLite, PostgreSQL, MySQL, or SQL Server to create
                    databases and inspect live table data.
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link href="/engines">Open Engines</Link>
                </Button>
              </div>
            ) : activeDataset === null ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Database className="size-8 text-muted-dim" />
                <div className="flex flex-col gap-1">
                  <p className="text-[13px] font-medium">No database selected</p>
                  <p className="max-w-sm text-[11.5px] text-muted-dim">
                    Pick a database from the sidebar, or create one in Playground.
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link href="/playground">
                    <Plus data-icon="inline-start" />
                    New database
                  </Link>
                </Button>
              </div>
            ) : resolvedTable === null ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Table2 className="size-8 text-muted-dim" />
                <div className="flex flex-col gap-1">
                  <p className="text-[13px] font-medium">
                    Database &ldquo;{activeDataset.name}&rdquo; has no tables
                  </p>
                  <p className="max-w-sm text-[11.5px] text-muted-dim">
                    Create tables in Playground to inspect their structure and rows
                    here.
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link href="/playground">Open Playground</Link>
                </Button>
              </div>
            ) : (
              <div className="flex h-full min-h-0 flex-col bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-alt px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[12.5px] font-semibold text-foreground">
                      <Table2 className="size-3.5 text-primary" />
                      <span>{resolvedTable.name}</span>
                    </div>
                    <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
                      {totalRows.toLocaleString()} {totalRows === 1 ? "row" : "rows"}
                    </Badge>
                    <div className="flex border border-border">
                      <button
                        type="button"
                        onClick={() => setView("data")}
                        className={cn(
                          "h-6 px-2.5 text-[11px] transition-colors",
                          view === "data"
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-dim hover:text-foreground",
                        )}
                      >
                        Data
                      </button>
                      <button
                        type="button"
                        onClick={() => setView("structure")}
                        className={cn(
                          "h-6 px-2.5 text-[11px] transition-colors",
                          view === "structure"
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-dim hover:text-foreground",
                        )}
                      >
                        Structure ({resolvedTable.columns.length})
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {view === "data" ? (
                      <>
                        {selectedRows.size > 0 ? (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="destructive" size="xs">
                                <Trash2 data-icon="inline-start" />
                                Delete ({selectedRows.size})
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  Delete {selectedRows.size}{" "}
                                  {selectedRows.size === 1 ? "row" : "rows"}?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  Deletes the selected records from{" "}
                                  {resolvedTable.name}. This cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                  onClick={() => void handleDeleteSelectedRows()}
                                >
                                  Delete rows
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setInsertOpen(true)}
                        >
                          <Plus data-icon="inline-start" />
                          Insert row
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={rows.length === 0}
                          onClick={() => {
                            const colNames = resolvedTable.columns.map((c) => c.name);
                            downloadTextFile(
                              `${resolvedTable.name}.csv`,
                              serializeRowsToCsv(colNames, rows),
                              "text/csv;charset=utf-8",
                            );
                          }}
                        >
                          <Download data-icon="inline-start" />
                          CSV
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={rows.length === 0}
                          onClick={() =>
                            downloadTextFile(
                              `${resolvedTable.name}.json`,
                              JSON.stringify(rows, null, 2),
                              "application/json",
                            )
                          }
                        >
                          <Download data-icon="inline-start" />
                          JSON
                        </Button>
                      </>
                    ) : null}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={handleOpenInEditor}
                        >
                          <Code2 data-icon="inline-start" />
                          Query
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        Open a SELECT query for {resolvedTable.name} in Playground
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                {view === "data" ? (
                  <>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        setPage(1);
                        setAppliedSearch(searchInput);
                      }}
                      className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-1.5"
                    >
                      <Select
                        value={filterColumn}
                        onValueChange={(value) => {
                          setFilterColumn(value);
                          if (appliedSearch) {
                            setPage(1);
                          }
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          className="h-7 min-w-36 border-border font-mono text-[11px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="start">
                          <SelectGroup>
                            <SelectItem value="__all__" className="font-mono text-[11px]">
                              All columns
                            </SelectItem>
                            {resolvedTable.columns.map((col) => (
                              <SelectItem
                                key={col.name}
                                value={col.name}
                                className="font-mono text-[11px]"
                              >
                                {col.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <div className="relative min-w-48 flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3 -translate-y-1/2 text-muted-dim" />
                        <Input
                          value={searchInput}
                          onChange={(event) => setSearchInput(event.target.value)}
                          placeholder={`Filter rows in ${resolvedTable.name}...`}
                          className="h-7 bg-surface-alt pl-7 font-mono text-[11.5px]"
                        />
                      </div>
                      <Button type="submit" size="xs" variant="outline">
                        Filter
                      </Button>
                      {appliedSearch ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            setSearchInput("");
                            setAppliedSearch("");
                            setPage(1);
                          }}
                        >
                          Clear
                        </Button>
                      ) : null}
                    </form>

                    {gridError ? (
                      <div className="flex items-center justify-between gap-2 border-b border-error/40 bg-error/10 px-3 py-1.5 font-mono text-[11px] text-error">
                        <span className="min-w-0 break-all">{gridError}</span>
                        <button
                          type="button"
                          aria-label="Dismiss error"
                          onClick={() => setGridError(null)}
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ) : null}

                    <div className="flex min-h-0 flex-1">
                      <StudioDataGrid
                        columns={gridColumns}
                        rows={rows}
                        totalRows={totalRows}
                        page={page}
                        pageSize={pageSize}
                        onPageChange={setPage}
                        onPageSizeChange={(nextSize) => {
                          setPageSize(nextSize);
                          setPage(1);
                        }}
                        sort={sort}
                        onSort={handleToggleSort}
                        selectedRows={selectedRows}
                        onToggleRow={handleToggleRow}
                        onToggleAllRows={handleToggleAllRows}
                        selectedCell={selectedCell}
                        onSelectCell={setSelectedCell}
                        loading={gridLoading}
                      />

                      {selectedCell && activeCellRow && activeCellColMeta ? (
                        <CellInspectorPane
                          key={`${selectedCell.rowIndex}:${selectedCell.column}`}
                          table={resolvedTable}
                          row={activeCellRow}
                          column={activeCellColMeta}
                          value={selectedCell.value}
                          dialect={activeDialect}
                          onClose={() => setSelectedCell(null)}
                          onSaved={() => {
                            reloadTableData();
                          }}
                        />
                      ) : null}
                    </div>
                  </>
                ) : (
                  <TableStructureView
                    table={resolvedTable}
                    onSelectRelatedTable={(target) => {
                      setSelectedTable(target);
                      resetTableControls();
                    }}
                  />
                )}
              </div>
            )}
          </ResizablePanel>
        </Group>
      </div>

      {resolvedTable && insertOpen ? (
        <InsertRowDialog
          key={`${resolvedTable.name}:${resolvedTable.columns.length}`}
          open={insertOpen}
          onOpenChange={setInsertOpen}
          table={resolvedTable}
          dialect={activeDialect}
          onInserted={() => {
            setSearchInput("");
            setAppliedSearch("");
            void refreshSchema();
            reloadTableData();
          }}
        />
      ) : null}
    </PageShell>
  );
}

function CellInspectorPane({
  table,
  row,
  column,
  value,
  dialect,
  onClose,
  onSaved,
}: {
  table: TableInfo;
  row: Record<string, unknown>;
  column: TableInfo["columns"][number];
  value: unknown;
  dialect: EngineDialect;
  onClose: () => void;
  onSaved: () => void;
}): React.ReactElement {
  const initialText =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value, null, 2)
        : String(value);

  const [draft, setDraft] = useState(initialText);
  const [useNull, setUseNull] = useState(value === null || value === undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const canEdit =
    (table.primaryKey?.length ?? 0) > 0 ||
    table.columns.some((col) => col.primaryKey);

  const save = async (): Promise<void> => {
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    const sql = buildUpdateCellQuery(
      table,
      row,
      column.name,
      { useNull, raw: draft },
      dialect,
    );
    if (!sql) return;
    setSaving(true);
    setError(null);
    try {
      const res = await bridge.execute(sql);
      const err = res.find((item) => item.error !== undefined)?.error;
      if (err) {
        setError(err);
        return;
      }
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="Cell inspector"
      className="flex w-72 shrink-0 flex-col border-l border-border bg-surface-alt/70"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-mono text-[11.5px] font-semibold text-foreground">
            {column.primaryKey ? (
              <KeyRound className="size-3 shrink-0 text-primary" />
            ) : null}
            <span className="truncate">{column.name}</span>
          </div>
          <p className="font-mono text-[10px] uppercase text-muted-dim">
            {column.type || "TEXT"} {column.notNull ? "· NOT NULL" : "· NULLABLE"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close cell inspector"
          onClick={onClose}
          className="p-1 text-muted-dim hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div className="flex items-center justify-between gap-2">
          {!column.notNull ? (
            <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-muted">
              <Checkbox
                checked={useNull}
                onCheckedChange={(checked) => setUseNull(checked === true)}
              />
              NULL
            </label>
          ) : (
            <span className="font-mono text-[10px] uppercase text-muted-dim">
              Required
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              void navigator.clipboard?.writeText(useNull ? "NULL" : draft);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        <Textarea
          value={useNull ? "" : draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (useNull) setUseNull(false);
          }}
          readOnly={!canEdit}
          placeholder={useNull ? "NULL" : "Value..."}
          className="min-h-40 resize-y bg-surface font-mono text-[11.5px]"
        />

        {!canEdit ? (
          <p className="text-[11px] text-muted-dim">
            Read-only preview: add a primary key to enable direct cell updates.
          </p>
        ) : null}

        {error ? (
          <p className="border border-error/40 bg-error/10 p-2 font-mono text-[10.5px] text-error">
            {error}
          </p>
        ) : null}
      </div>

      {canEdit ? (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-3 py-2">
          <Button
            type="button"
            size="xs"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? <Loader2 className="size-3 animate-spin" /> : null}
            Save cell
          </Button>
        </div>
      ) : null}
    </aside>
  );
}

function TableStructureView({
  table,
  onSelectRelatedTable,
}: {
  table: TableInfo;
  onSelectRelatedTable: (name: string) => void;
}): React.ReactElement {
  const fkMap = new Map(table.foreignKeys.map((fk) => [fk.from, fk]));
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="border border-border bg-surface">
        <table className="w-full border-collapse text-left font-mono text-[11.5px]">
          <thead className="border-b border-border bg-surface-alt text-[10px] uppercase tracking-wider text-muted-dim">
            <tr>
              <th className="w-12 border-r border-border px-3 py-2 text-right">#</th>
              <th className="border-r border-border px-3 py-2">Column</th>
              <th className="border-r border-border px-3 py-2">Type</th>
              <th className="border-r border-border px-3 py-2">Constraints</th>
              <th className="border-r border-border px-3 py-2">Default</th>
              <th className="px-3 py-2">Foreign key</th>
            </tr>
          </thead>
          <tbody>
            {table.columns.map((col, idx) => {
              const fk = fkMap.get(col.name);
              return (
                <tr key={col.name} className="border-b border-border/70 last:border-b-0">
                  <td className="border-r border-border/70 px-3 py-2 text-right tabular-nums text-muted-dim">
                    {idx + 1}
                  </td>
                  <td className="border-r border-border/70 px-3 py-2 font-semibold text-foreground">
                    <span className="flex items-center gap-1.5">
                      {col.primaryKey ? (
                        <KeyRound className="size-3 text-primary" />
                      ) : fk ? (
                        <Link2 className="size-3 text-muted" />
                      ) : null}
                      {col.name}
                    </span>
                  </td>
                  <td className="border-r border-border/70 px-3 py-2 uppercase text-muted">
                    {col.type || "TEXT"}
                  </td>
                  <td className="border-r border-border/70 px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {col.primaryKey ? (
                        <Badge variant="default" className="h-4 px-1 text-[9.5px]">
                          PK
                        </Badge>
                      ) : null}
                      {col.notNull ? (
                        <Badge variant="secondary" className="h-4 px-1 text-[9.5px]">
                          NOT NULL
                        </Badge>
                      ) : (
                        <span className="text-[10.5px] text-muted-dim">NULLABLE</span>
                      )}
                    </div>
                  </td>
                  <td className="border-r border-border/70 px-3 py-2 text-muted">
                    {col.defaultValue === null || col.defaultValue === undefined
                      ? "—"
                      : String(col.defaultValue)}
                  </td>
                  <td className="px-3 py-2">
                    {fk ? (
                      <button
                        type="button"
                        onClick={() => onSelectRelatedTable(fk.table)}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Link2 className="size-3" />
                        {fk.table}.{fk.to}
                      </button>
                    ) : (
                      <span className="text-muted-dim">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
