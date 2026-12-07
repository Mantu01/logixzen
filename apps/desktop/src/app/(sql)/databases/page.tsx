"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Database,
  Plus,
  RefreshCw,
  Search,
  Server,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type { TableInfo } from "@/shared/desktop-api";
import { SchemaPanel } from "@/components/playground/SchemaPanel";
import {
  CellInspectorPane,
  TableStructureView,
} from "@/components/databases/database-inspectors";
import { InsertRowDialog } from "@/components/databases/insert-row-dialog";
import {
  TableWorkspaceToolbar,
  type StudioView,
} from "@/components/databases/table-workspace-toolbar";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useTableBrowser } from "@/features/databases/useTableBrowser";
import { useIsDesktop } from "@/hooks/use-media-query";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { filterDatasetsForEngine } from "@/lib/dataset-from-sql";
import { quoteIdent } from "@/lib/studio-sql";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { useQueryFilesStore } from "@/stores/useQueryFilesStore";
import { PageShell } from "@logixzen/ui/components/page-header";
import { StudioDataGrid } from "@logixzen/ui/components/studio-data-grid";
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
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@logixzen/ui/components/ui/empty";
import { Input } from "@logixzen/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { cn } from "@logixzen/ui/lib/utils";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";

const DATABASES_SIDEBAR_KEY = "logixzen.databasesPanel.collapsed";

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
  const connectionStatus = useSqlStore((state) => state.connectionStatus);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const isLoading = useSqlStore((state) => state.isLoading);
  const activeDataset = useSqlStore((state) => state.getActiveDataset());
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
  } = usePanelCollapse(DATABASES_SIDEBAR_KEY, false, { shortcut: true });

  const isDesktop = useIsDesktop();
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [view, setView] = useState<StudioView>("data");
  const [mobilePane, setMobilePane] = useState<"browser" | "sidebar">("browser");
  const [insertOpen, setInsertOpen] = useState(false);

  const engineDatabases = useMemo(
    () => filterDatasetsForEngine(databases, activeOptionId),
    [databases, activeOptionId],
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

  const browser = useTableBrowser({
    resolvedTable,
    engineInstalled,
    activeDatasetId,
    activeDialect,
  });

  const handleSelectDatabase = async (datasetId: string): Promise<void> => {
    await activateDataset(datasetId);
    setSelectedTable(null);
    browser.resetTableControls();
  };

  const handleOpenInEditor = (): void => {
    if (!resolvedTable) return;
    const tableSql = `SELECT * FROM ${quoteIdent(resolvedTable.name, activeDialect)};`;
    newQueryFile(`${resolvedTable.name}.sql`, tableSql);
    router.push("/playground");
  };

  const renderSchemaSidebar = (
    collapsed: boolean,
    onToggle?: () => void,
  ): React.ReactElement => (
    <SchemaPanel
      side="left"
      showColumns={false}
      tables={activeTables}
      activeTable={resolvedTable?.name ?? null}
      onSelectTable={(name) => {
        setSelectedTable(name);
        browser.resetTableControls();
        setMobilePane("browser");
      }}
      collapsed={collapsed}
      onToggleCollapsed={onToggle}
      databases={databases}
      activeDatasetId={activeDatasetId}
      activeOptionId={activeOptionId}
      onSelectDatabase={(datasetId) => void handleSelectDatabase(datasetId)}
    />
  );

  const mainContent =
    !hydrated || connectionStatus === "connecting" || isLoading ? (
      <LoadingSpinner label="Loading databases" />
    ) : !engineInstalled ? (
      <EmptyStatePanel
        icon={<Server />}
        title="No SQL engine installed"
        description="Install SQLite, PostgreSQL, MySQL, or SQL Server to create databases and inspect live table data."
        href="/engines"
        action="Open Engines"
      />
    ) : activeDataset === null ? (
      <EmptyStatePanel
        icon={<Database />}
        title="No database selected"
        description="Select a database from the sidebar, or create one in the SQL Editor."
        href="/playground"
        action={
          <>
            <Plus data-icon="inline-start" />
            New database
          </>
        }
      />
    ) : resolvedTable === null ? (
      <EmptyStatePanel
        icon={<Table2 />}
        title={`Database “${activeDataset.name}” has no tables`}
        description="Create tables in the SQL Editor to inspect their structure and rows here."
        href="/playground"
        action="Open Editor"
      />
    ) : (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        <TableWorkspaceToolbar
          table={resolvedTable}
          totalRows={browser.totalRows}
          view={view}
          onViewChange={setView}
          selectedCount={browser.selectedRows.size}
          rows={browser.rows}
          onDeleteSelected={browser.handleDeleteSelectedRows}
          onInsertOpen={() => setInsertOpen(true)}
          onOpenInEditor={handleOpenInEditor}
        />

        {view === "data" ? (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                browser.setPage(1);
                browser.setAppliedSearch(browser.searchInput);
              }}
              className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-1.5"
            >
              <Select
                value={browser.filterColumn}
                onValueChange={(value) => {
                  browser.setFilterColumn(value);
                  if (browser.appliedSearch) {
                    browser.setPage(1);
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="Filter column"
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
                  value={browser.searchInput}
                  onChange={(event) => browser.setSearchInput(event.target.value)}
                  placeholder={`Filter rows in ${resolvedTable.name}...`}
                  aria-label={`Filter rows in ${resolvedTable.name}`}
                  className="h-7 bg-surface-alt pl-7 font-mono text-[11.5px]"
                />
              </div>
              <Button type="submit" size="xs" variant="outline">
                Filter
              </Button>
              {browser.appliedSearch ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    browser.setSearchInput("");
                    browser.setAppliedSearch("");
                    browser.setPage(1);
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </form>

            {browser.gridError ? (
              <div className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 font-mono text-[11px] text-destructive">
                <span className="min-w-0 break-all">{browser.gridError}</span>
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => browser.setGridError(null)}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}

            <div className="relative flex min-h-0 flex-1">
              <StudioDataGrid
                columns={browser.gridColumns}
                rows={browser.rows}
                totalRows={browser.totalRows}
                page={browser.page}
                pageSize={browser.pageSize}
                onPageChange={browser.setPage}
                onPageSizeChange={(nextSize) => {
                  browser.setPageSize(nextSize);
                  browser.setPage(1);
                }}
                sort={browser.sort}
                onSort={browser.handleToggleSort}
                selectedRows={browser.selectedRows}
                onToggleRow={browser.handleToggleRow}
                onToggleAllRows={browser.handleToggleAllRows}
                selectedCell={browser.selectedCell}
                onSelectCell={browser.setSelectedCell}
                loading={browser.gridLoading}
              />

              {browser.selectedCell &&
              browser.activeCellRow &&
              browser.activeCellColMeta ? (
                <CellInspectorPane
                  key={`${browser.selectedCell.rowIndex}:${browser.selectedCell.column}`}
                  table={resolvedTable}
                  row={browser.activeCellRow}
                  column={browser.activeCellColMeta}
                  value={browser.selectedCell.value}
                  dialect={activeDialect}
                  onClose={() => browser.setSelectedCell(null)}
                  onSaved={browser.reloadTableData}
                />
              ) : null}
            </div>
          </>
        ) : (
          <TableStructureView
            table={resolvedTable}
            onSelectRelatedTable={(target) => {
              setSelectedTable(target);
              browser.resetTableControls();
            }}
          />
        )}
      </div>
    );

  return (
    <PageShell
      title="Databases"
      subtitle={
        activeDataset
          ? `${activeDataset.name} · ${activeEngineName} · ${activeTables.length} ${activeTables.length === 1 ? "table" : "tables"}`
          : engineInstalled
            ? `${activeEngineName} · ${engineDatabases.length} ${engineDatabases.length === 1 ? "database" : "databases"}`
            : "Browse created databases, inspect tables and explore live rows"
      }
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={browser.gridLoading}
            onClick={() => {
              if (!engineInstalled || connectionStatus !== "ready") {
                void autoConnect({ force: true });
              } else {
                void refreshSchema(true);
              }
              browser.reloadTableData();
            }}
          >
            <RefreshCw
              data-icon="inline-start"
              className={browser.gridLoading ? "animate-spin" : ""}
            />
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
                    variant="destructive"
                    onClick={() => {
                      void dropDatabase(activeDataset.id);
                      setSelectedTable(null);
                      browser.resetTableControls();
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
        {!isDesktop ? (
          <div className="flex shrink-0 border-b border-border bg-surface">
          <button
            type="button"
            onClick={() => setMobilePane("browser")}
            className={cn(
              "h-8 flex-1 text-[11.5px] font-medium transition-colors",
              mobilePane === "browser"
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-dim hover:text-foreground",
            )}
          >
            {resolvedTable ? resolvedTable.name : "Browse"}
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("sidebar")}
            className={cn(
              "h-8 flex-1 border-l border-border text-[11.5px] font-medium transition-colors",
              mobilePane === "sidebar"
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-dim hover:text-foreground",
            )}
          >
            Databases ({activeTables.length})
          </button>
        </div>
        ) : null}

        <div className="min-h-0 min-w-0 flex-1">
          {!isDesktop ? (
            mobilePane === "browser" ? mainContent : renderSchemaSidebar(false)
          ) : (
            <Group orientation="horizontal" className="h-full min-h-0 min-w-0 flex-1">
              <ResizablePanel
                panelRef={sidebarRef}
                defaultSize={sidebarCollapsed ? 32 : 264}
                minSize={160}
                maxSize={380}
                collapsible
                collapsedSize={32}
                onResize={handleSidebarResize}
              >
                {renderSchemaSidebar(sidebarCollapsed, toggleSidebar)}
              </ResizablePanel>

              <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

              <ResizablePanel minSize={200}>{mainContent}</ResizablePanel>
            </Group>
          )}
        </div>
      </div>

      {resolvedTable && insertOpen ? (
        <InsertRowDialog
          key={`${resolvedTable.name}:${resolvedTable.columns.length}`}
          open={insertOpen}
          onOpenChange={setInsertOpen}
          table={resolvedTable}
          dialect={activeDialect}
          onInserted={() => {
            browser.setSearchInput("");
            browser.setAppliedSearch("");
            browser.reloadTableData();
          }}
        />
      ) : null}
    </PageShell>
  );
}

function EmptyStatePanel({
  icon,
  title,
  description,
  href,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  href: string;
  action: React.ReactNode;
}): React.ReactElement {
  return (
    <Empty className="h-full border-0">
      <EmptyHeader>
        <EmptyMedia>{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild size="sm">
          <Link href={href}>{action}</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
