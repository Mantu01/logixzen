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
import type { EngineDialect, EngineOptionId } from "@/shared/engines";
import type { TableInfo } from "@/shared/desktop-api";
import { ENGINE_CATALOG } from "@/shared/engine-catalog";
import { dialectLabel } from "@/lib/sql-editor";
import { isDatasetForEngine } from "@/lib/dataset-from-sql";
import { waitForJob } from "@/lib/engine-jobs";
import {
  buildBrowseQuery,
  buildCountQuery,
  buildDeleteRowsQuery,
  buildInsertRowQuery,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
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
import { NewDatabaseDialog } from "@/components/databases/new-database-dialog";
import { cn } from "@logixzen/ui/lib/utils";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";

type StudioView = "data" | "structure";

function isEngineOptionId(value: string | undefined): value is EngineOptionId {
  return value !== undefined && ENGINE_CATALOG.some((item) => item.id === value);
}

function engineBadgeLabel(dialect?: EngineDialect, engineId?: string): string {
  if (dialect) return dialectLabel(dialect);
  if (!engineId) return "Universal";
  const match = ENGINE_CATALOG.find((item) => item.id === engineId);
  return match ? dialectLabel(match.dialect) : engineId.toUpperCase();
}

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
  const hydrated = usePackStore((state) => state.hydrated);

  const schema = useSqlStore((state) => state.schema);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const syncCreatedDataset = useSqlStore((state) => state.syncCreatedDataset);
  const dropDatabase = useSqlStore((state) => state.dropDatabase);
  const autoConnect = useSqlStore((state) => state.autoConnect);
  const newQueryFile = useQueryFilesStore((state) => state.newFile);

  const [installedIds, setInstalledIds] = useState<Set<EngineOptionId>>(
    () => new Set(),
  );
  const [engineFilter, setEngineFilter] = useState<"all" | EngineOptionId>("all");
  const [dbSearch, setDbSearch] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [switchingEngine, setSwitchingEngine] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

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

  useEffect(() => {
    let active = true;
    const setupApi = window.logixzen?.setup;
    if (!setupApi) return;
    void setupApi
      .installations()
      .then((res) => {
        if (!active || !res.ok) return;
        setInstalledIds(
          new Set(
            res.data
              .filter(
                (rec) =>
                  rec.status === "installed" ||
                  rec.status === "ready" ||
                  rec.status === "stopped" ||
                  rec.status === "verifying" ||
                  rec.status === "needs-repair",
              )
              .map((rec) => rec.optionId),
          ),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeOptionId]);

  const activeDataset = useMemo(
    () =>
      databases.find(
        (item) =>
          item.id === activeDatasetId &&
          isDatasetForEngine(item, activeOptionId),
      ) ?? null,
    [databases, activeDatasetId, activeOptionId],
  );

  const visibleDatabases = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return databases.filter((db) => {
      if (engineFilter !== "all") {
        if (db.engineId && db.engineId !== engineFilter) return false;
        if (!db.engineId && engineFilter !== activeOptionId) return false;
      }
      if (q && !db.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [databases, engineFilter, activeOptionId, dbSearch]);

  const engineFilterOptions = useMemo(() => {
    const seen = new Set<EngineOptionId>();
    for (const id of installedIds) seen.add(id);
    for (const db of databases) {
      if (isEngineOptionId(db.engineId)) seen.add(db.engineId);
    }
    return ENGINE_CATALOG.filter((entry) => seen.has(entry.id));
  }, [installedIds, databases]);

  const activeTables = useMemo<TableInfo[]>(() => {
    if (isInitialized && activeDatasetId !== null) return schema;
    return [];
  }, [isInitialized, activeDatasetId, schema]);

  const filteredTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return q
      ? activeTables.filter((table) => table.name.toLowerCase().includes(q))
      : activeTables;
  }, [activeTables, tableSearch]);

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

  const handleSelectDatabase = async (
    datasetId: string,
    targetEngineRaw?: string,
  ): Promise<void> => {
    const targetEngineId = isEngineOptionId(targetEngineRaw)
      ? targetEngineRaw
      : undefined;
    setSwitchError(null);
    if (targetEngineId && targetEngineId !== activeOptionId) {
      if (!installedIds.has(targetEngineId) && installedIds.size > 0) {
        const entry = ENGINE_CATALOG.find((item) => item.id === targetEngineId);
        setSwitchError(
          `${entry?.displayName ?? targetEngineId} is not installed. Reinstall it in Engines to open this database.`,
        );
        return;
      }
      const setupApi = window.logixzen?.setup;
      if (!setupApi) return;
      const entry = ENGINE_CATALOG.find((item) => item.id === targetEngineId);
      setSwitchingEngine(entry?.displayName ?? targetEngineId);
      try {
        const started = await setupApi.switch(targetEngineId);
        if (!started.ok) {
          setSwitchError(started.failure.cause);
          return;
        }
        const finished = await waitForJob(started.data.id);
        if (finished?.state !== "succeeded") {
          setSwitchError(
            finished?.failure?.cause ?? `Failed to switch to ${targetEngineId}.`,
          );
          return;
        }
        await autoConnect();
        await activateDataset(datasetId);
        setSelectedTable(null);
        resetTableControls();
      } catch (caught) {
        setSwitchError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setSwitchingEngine(null);
      }
      return;
    }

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
          <NewDatabaseDialog
            disabled={!engineInstalled}
            onCreate={async (dataset) => {
              await syncCreatedDataset(dataset);
              setSelectedTable(null);
              resetTableControls();
            }}
          />
        </div>
      }
      bodyClassName="overflow-hidden"
    >
      <div className="flex h-full min-h-0 flex-col">
        {switchError ? (
          <div className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-[11.5px] text-destructive">
            <span>{switchError}</span>
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" size="xs">
                <Link href="/engines">Open Engines</Link>
              </Button>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => setSwitchError(null)}
                className="p-0.5 hover:opacity-75"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        {switchingEngine ? (
          <div className="flex items-center gap-2 border-b border-border bg-surface-alt px-3 py-1.5 font-mono text-[11px] text-foreground">
            <Loader2 className="size-3.5 animate-spin text-primary" />
            Switching engine to {switchingEngine}…
          </div>
        ) : null}

        <Group orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel defaultSize={270} minSize={210} maxSize={380}>
            <aside
              aria-label="Databases and tables explorer"
              className="flex h-full min-h-0 flex-col border-r border-border bg-surface-alt/50"
            >
              <div className="flex flex-col gap-2 border-b border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-dim">
                    Databases ({visibleDatabases.length})
                  </span>
                </div>
                {engineFilterOptions.length > 1 ? (
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setEngineFilter("all")}
                      className={cn(
                        "border px-1.5 py-0.5 font-mono text-[10px] uppercase transition-colors",
                        engineFilter === "all"
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border text-muted-dim hover:text-foreground",
                      )}
                    >
                      All
                    </button>
                    {engineFilterOptions.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => setEngineFilter(entry.id)}
                        className={cn(
                          "border px-1.5 py-0.5 font-mono text-[10px] uppercase transition-colors",
                          engineFilter === entry.id
                            ? "border-primary bg-primary/15 text-foreground"
                            : "border-border text-muted-dim hover:text-foreground",
                        )}
                      >
                        {dialectLabel(entry.dialect)}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-dim" />
                  <Input
                    value={dbSearch}
                    onChange={(event) => setDbSearch(event.target.value)}
                    placeholder="Filter databases..."
                    className="h-7 bg-surface pl-7 font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="max-h-56 min-h-24 overflow-y-auto border-b border-border">
                {visibleDatabases.length === 0 ? (
                  <p className="px-3 py-4 text-[11px] text-muted-dim">
                    {hydrated
                      ? "No databases created yet. Use New database or run CREATE DATABASE in Editor."
                      : "Loading databases…"}
                  </p>
                ) : (
                  visibleDatabases.map((db) => {
                    const isActive =
                      db.id === activeDatasetId &&
                      (!db.engineId || db.engineId === activeOptionId);
                    const isOtherEngine = Boolean(
                      db.engineId && db.engineId !== activeOptionId,
                    );
                    const tableCount = isActive
                      ? activeTables.length
                      : db.tables.length;
                    return (
                      <div
                        key={db.id}
                        className={cn(
                          "group flex items-center justify-between gap-1.5 border-b border-border/50 px-2.5 py-1.5 text-[11.5px] transition-colors",
                          isActive
                            ? "bg-accent text-accent-foreground"
                            : "hover:bg-surface-hover",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectDatabase(db.id, db.engineId)
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className={cn(
                              "size-1.5 shrink-0",
                              isActive
                                ? "bg-success"
                                : isOtherEngine
                                  ? "bg-muted-dim/50"
                                  : "bg-border",
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono font-medium">
                                {db.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase text-muted-dim">
                              <span>
                                {engineBadgeLabel(db.dialect, db.engineId)}
                              </span>
                              <span>·</span>
                              <span>
                                {tableCount}{" "}
                                {tableCount === 1 ? "table" : "tables"}
                              </span>
                            </div>
                          </div>
                        </button>
                        {!isOtherEngine || !db.engineId ? (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Drop database ${db.name}`}
                                className="p-1 text-muted-dim opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  Drop database {db.name}?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  Deletes {db.name} and removes all of its
                                  tables and rows from {activeEngineName}.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                  onClick={() => void dropDatabase(db.id)}
                                >
                                  Drop database
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex flex-col gap-1.5 border-b border-border p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-dim">
                      Tables ({activeTables.length})
                    </span>
                    {activeDataset ? (
                      <Badge variant="outline" className="h-4 px-1.5 font-mono text-[9.5px]">
                        {activeDataset.name}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-dim" />
                    <Input
                      value={tableSearch}
                      onChange={(event) => setTableSearch(event.target.value)}
                      placeholder="Filter tables..."
                      className="h-7 bg-surface pl-7 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-1">
                  {activeDataset === null ? (
                    <p className="px-2 py-4 text-[11px] text-muted-dim">
                      Select a database above to inspect its tables.
                    </p>
                  ) : filteredTables.length === 0 ? (
                    <p className="px-2 py-4 text-[11px] text-muted-dim">
                      {activeTables.length === 0
                        ? "This database has 0 tables."
                        : "No matching tables."}
                    </p>
                  ) : (
                    filteredTables.map((table) => {
                      const active = resolvedTable?.name === table.name;
                      return (
                        <button
                          key={table.name}
                          type="button"
                          onClick={() => {
                            setSelectedTable(table.name);
                            resetTableControls();
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left font-mono text-[11.5px] transition-colors",
                            active
                              ? "bg-primary/15 font-medium text-foreground"
                              : "text-muted hover:bg-surface-hover hover:text-foreground",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <Table2 className="size-3 shrink-0 text-primary" />
                            <span className="truncate">{table.name}</span>
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums text-muted-dim">
                            {table.columns.length}c
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </aside>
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
                    Pick a database from the explorer on the left, create a new
                    database, or run CREATE DATABASE in Editor.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <NewDatabaseDialog
                    onCreate={async (dataset) => {
                      await syncCreatedDataset(dataset);
                      setSelectedTable(null);
                    }}
                  />
                  <Button asChild variant="outline" size="sm">
                    <Link href="/playground">Open Editor</Link>
                  </Button>
                </div>
              </div>
            ) : resolvedTable === null ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Table2 className="size-8 text-muted-dim" />
                <div className="flex flex-col gap-1">
                  <p className="text-[13px] font-medium">
                    Database &ldquo;{activeDataset.name}&rdquo; has no tables
                  </p>
                  <p className="max-w-sm text-[11.5px] text-muted-dim">
                    Run CREATE TABLE statements in Editor to populate tables and
                    inspect their data here.
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link href="/playground">Write DDL in Editor</Link>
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
                        Open SELECT query for {resolvedTable.name} in Editor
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
          key={resolvedTable.name}
          open={insertOpen}
          onOpenChange={setInsertOpen}
          table={resolvedTable}
          dialect={activeDialect}
          onInserted={() => {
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

interface InsertFieldDraft {
  raw: string;
  useNull: boolean;
  omit: boolean;
}

function initialInsertFields(table: TableInfo): Record<string, InsertFieldDraft> {
  const next: Record<string, InsertFieldDraft> = {};
  for (const col of table.columns) {
    const hasDefault = col.defaultValue !== null && col.defaultValue !== undefined;
    const isAuto =
      col.primaryKey &&
      /^(serial|bigserial|smallserial|int|integer|bigint)/i.test(col.type);
    next[col.name] = {
      raw: "",
      useNull: !col.notNull && !hasDefault && !isAuto,
      omit: hasDefault || isAuto,
    };
  }
  return next;
}

function InsertRowDialog({
  open,
  onOpenChange,
  table,
  dialect,
  onInserted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: TableInfo;
  dialect: EngineDialect;
  onInserted: () => void;
}): React.ReactElement {
  const [fields, setFields] = useState<Record<string, InsertFieldDraft>>(() =>
    initialInsertFields(table),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    const payload = table.columns.map((col) => {
      const entry = fields[col.name] ?? { raw: "", useNull: false, omit: false };
      return {
        column: col.name,
        useNull: entry.useNull,
        raw: entry.raw,
        omit: entry.omit,
      };
    });
    const sql = buildInsertRowQuery(table, payload, dialect);
    setBusy(true);
    setError(null);
    try {
      const res = await bridge.execute(sql);
      const err = res.find((item) => item.error !== undefined)?.error;
      if (err) {
        setError(err);
        return;
      }
      onOpenChange(false);
      onInserted();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] max-w-lg flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <div className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="font-mono text-[13px]">
            Insert row into {table.name}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-[11px]">
            Leave auto-increment or default columns set to Default to let the
            engine generate values.
          </DialogDescription>
        </div>

        <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {table.columns.map((col) => {
              const entry = fields[col.name] ?? {
                raw: "",
                useNull: false,
                omit: false,
              };
              const update = (patch: Partial<InsertFieldDraft>): void => {
                setFields((prev) => ({
                  ...prev,
                  [col.name]: { ...entry, ...patch },
                }));
              };
              return (
                <div
                  key={col.name}
                  className="flex flex-col gap-1.5 border border-border/70 bg-surface-alt/40 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[11.5px]">
                      {col.primaryKey ? (
                        <KeyRound className="size-3 text-primary" />
                      ) : null}
                      <span className="font-semibold text-foreground">
                        {col.name}
                      </span>
                      <span className="text-[10px] uppercase text-muted-dim">
                        {col.type || "TEXT"}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[10.5px] text-muted">
                      <label className="flex cursor-pointer items-center gap-1">
                        <Checkbox
                          checked={entry.omit}
                          onCheckedChange={(checked) =>
                            update({
                              omit: checked === true,
                              useNull: checked === true ? false : entry.useNull,
                            })
                          }
                        />
                        Default
                      </label>
                      {!col.notNull ? (
                        <label className="flex cursor-pointer items-center gap-1">
                          <Checkbox
                            checked={entry.useNull}
                            onCheckedChange={(checked) =>
                              update({
                                useNull: checked === true,
                                omit: checked === true ? false : entry.omit,
                              })
                            }
                          />
                          NULL
                        </label>
                      ) : null}
                    </div>
                  </div>
                  <Input
                    value={entry.omit || entry.useNull ? "" : entry.raw}
                    disabled={entry.omit || entry.useNull}
                    placeholder={
                      entry.omit
                        ? "Engine default"
                        : entry.useNull
                          ? "NULL"
                          : col.notNull
                            ? "Required value..."
                            : "Value..."
                    }
                    onChange={(event) =>
                      update({ raw: event.target.value, omit: false, useNull: false })
                    }
                    className="h-7 bg-surface font-mono text-[11.5px]"
                  />
                </div>
              );
            })}
            {error ? (
              <p className="border border-error/40 bg-error/10 p-2 font-mono text-[11px] text-error">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Insert row
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
