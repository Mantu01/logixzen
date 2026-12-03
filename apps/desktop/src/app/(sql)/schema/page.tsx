"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";
import {
  Grid2x2,
  Network,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { SqlRow, TableInfo } from "@/shared/desktop-api";
import { quoteIdent } from "@/lib/studio-sql";
import { PageShell } from "@logixzen/ui/components/page-header";
import { TableInspector } from "@logixzen/ui/components/table-inspector";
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
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@logixzen/ui/components/ui/empty";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import { SchemaPanel } from "@/components/playground/SchemaPanel";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useIsDesktop } from "@/hooks/use-media-query";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { tablesFromDataset } from "@/lib/dataset-from-sql";
import { dialectLabel } from "@/shared/dialect-sql";
import { cn } from "@logixzen/ui/lib/utils";

const ErDiagram = dynamic(
  () => import("@/features/schema/er-diagram").then((m) => m.ErDiagram),
  { ssr: false, loading: () => <LoadingSpinner /> },
);

type ViewMode = "diagram" | "tables";

const SCHEMA_COLLAPSED_KEY = "logixzen.schemaPanel.collapsed";

export default function SchemaPage(): React.ReactElement {
  const databases = usePackStore((state) => state.databases);
  const hydrated = usePackStore((state) => state.hydrated);

  const schema = useSqlStore((state) => state.schema);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const isLoading = useSqlStore((state) => state.isLoading);
  const connectionStatus = useSqlStore((state) => state.connectionStatus);
  const error = useSqlStore((state) => state.error);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const activeDataset = useSqlStore((state) => state.getActiveDataset());
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const dropDatabase = useSqlStore((state) => state.dropDatabase);
  const reseed = useSqlStore((state) => state.reseed);

  const isDesktop = useIsDesktop();
  const [view, setView] = useState<ViewMode>("diagram");
  const [mobilePane, setMobilePane] = useState<"main" | "sidebar">("main");
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const {
    panelRef: schemaPanelRef,
    collapsed: schemaCollapsed,
    toggle: toggleSchemaPanel,
    handleResize,
  } = usePanelCollapse(SCHEMA_COLLAPSED_KEY, false, { shortcut: true });

  const displayTables = useMemo<TableInfo[]>(() => {
    if (isInitialized) return schema;
    if (activeDataset) return tablesFromDataset(activeDataset);
    return [];
  }, [schema, isInitialized, activeDataset]);

  const [samplesByKey, setSamplesByKey] = useState<Record<string, SqlRow[]>>({});

  const inspectedTableName = useMemo(() => {
    if (view !== "tables" || displayTables.length === 0) return null;
    if (selectedTable && displayTables.some((t) => t.name === selectedTable)) {
      return selectedTable;
    }
    return displayTables[0]?.name ?? null;
  }, [view, displayTables, selectedTable]);

  const sampleCacheKey =
    isInitialized && inspectedTableName
      ? `${activeOptionId}:${activeDatasetId ?? ""}:${inspectedTableName}`
      : null;

  useEffect(() => {
    if (!sampleCacheKey || !inspectedTableName) return;
    const current = displayTables.find((t) => t.name === inspectedTableName);
    if (!current || current.sampleRows.length > 0 || sampleCacheKey in samplesByKey) {
      return;
    }
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    let active = true;
    const ident = quoteIdent(inspectedTableName, activeDialect);
    const sampleSql =
      activeDialect === "tsql"
        ? `SELECT TOP 5 * FROM ${ident};`
        : `SELECT * FROM ${ident} LIMIT 5;`;
    void bridge
      .execute(sampleSql)
      .then((res) => {
        if (!active) return;
        const rows = res[0]?.rows ?? [];
        setSamplesByKey((prev) =>
          sampleCacheKey in prev ? prev : { ...prev, [sampleCacheKey]: rows },
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sampleCacheKey, inspectedTableName, displayTables, activeDialect, samplesByKey]);

  const inspectorTables = useMemo(() => {
    if (!sampleCacheKey || !inspectedTableName) return displayTables;
    const cached = samplesByKey[sampleCacheKey];
    if (!cached) return displayTables;
    return displayTables.map((t) =>
      t.name === inspectedTableName && t.sampleRows.length === 0
        ? { ...t, sampleRows: cached }
        : t,
    );
  }, [displayTables, sampleCacheKey, inspectedTableName, samplesByKey]);

  const tableCountLabel = `${displayTables.length} ${displayTables.length === 1 ? "table" : "tables"}`;

  const mainPane = (
    <div className="flex h-full min-h-0">
      {!hydrated || isLoading || connectionStatus === "connecting" ? (
        <LoadingSpinner label="Loading schema" />
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6">
          <p className="max-w-md text-center font-mono text-[12px] text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={() => void reseed()}>
            <RotateCcw data-icon="inline-start" /> Rebuild database
          </Button>
        </div>
      ) : displayTables.length === 0 ? (
        <EmptyDatabases activeDatabaseName={activeDataset?.name ?? null} />
      ) : view === "diagram" ? (
        <div className="min-w-0 flex-1">
          <ErDiagram
            tables={displayTables}
            highlightTable={selectedTable}
            onTableClick={setSelectedTable}
            onClearSelection={() => setSelectedTable(null)}
            storageKey={`${activeOptionId}:${activeDatasetId ?? "default"}`}
          />
        </div>
      ) : (
        <TableInspector
          tables={inspectorTables}
          selected={selectedTable}
          search={search}
          onSearch={setSearch}
          onSelect={setSelectedTable}
          hideTableSelector
        />
      )}
    </div>
  );

  const renderSchemaSidebar = (
    collapsed: boolean,
    onToggle?: () => void,
  ): React.ReactElement => (
    <SchemaPanel
      side="right"
      tables={displayTables}
      activeTable={selectedTable}
      onSelectTable={(table) => {
        setSelectedTable(table);
        setMobilePane("main");
      }}
      collapsed={collapsed}
      onToggleCollapsed={onToggle}
      databases={databases}
      activeDatasetId={activeDatasetId}
      activeOptionId={activeOptionId}
      onSelectDatabase={(datasetId) => void activateDataset(datasetId)}
    />
  );

  return (
    <PageShell
      title="Schema"
      subtitle={
        activeDataset
          ? `${activeDataset.name} · ${dialectLabel(activeDialect)} · ${tableCountLabel}`
          : isInitialized
            ? `${activeEngineName} · ${tableCountLabel}`
            : hydrated
              ? `${dialectLabel(activeDialect)} · No database selected`
              : undefined
      }
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <ToggleGroup
            type="single"
            value={view}
            onValueChange={(value) => {
              if (value === "diagram" || value === "tables") {
                setView(value);
              }
            }}
          >
            <ToggleGroupItem value="diagram" className="h-7 gap-1.5 px-2.5 text-[11.5px]">
              <Network className="size-3.5" />
              ER diagram
            </ToggleGroupItem>
            <ToggleGroupItem value="tables" className="h-7 gap-1.5 px-2.5 text-[11.5px]">
              <Grid2x2 className="size-3.5" />
              Tables
            </ToggleGroupItem>
          </ToggleGroup>
          {isInitialized && activeDatasetId !== null ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void reseed()}
              disabled={isLoading}
            >
              <RotateCcw data-icon="inline-start" /> Reset data
            </Button>
          ) : null}
          {activeDataset ? (
            <AlertDialog>
              <Tooltip>
                <TooltipTrigger asChild>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${activeDataset.name}`}
                      className="text-muted-dim hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </AlertDialogTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Remove {activeDataset.name} from library
                </TooltipContent>
              </Tooltip>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Remove {activeDataset.name}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    The database and its schema leave your library. Questions
                    that reference it stop working until it is imported again.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => void dropDatabase(activeDataset.id)}
                  >
                    Remove database
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
          <AddonAssistantControl
            open={assistantOpen}
            onToggle={() => setAssistantOpen((prev) => !prev)}
          />
          <Button asChild size="xs">
            <Link href="/playground">
              <Plus data-icon="inline-start" />
              New database
            </Link>
          </Button>
        </div>
      }
      bodyClassName="overflow-hidden"
    >
      <div className="relative flex h-full min-h-0 flex-col">
        {!isDesktop ? (
          <div className="flex shrink-0 border-b border-border bg-surface">
            <button
              type="button"
              onClick={() => setMobilePane("main")}
              className={cn(
                "h-8 flex-1 text-[11.5px] font-medium transition-colors",
                mobilePane === "main"
                  ? "border-b-2 border-primary text-foreground"
                  : "text-muted-dim hover:text-foreground",
              )}
            >
              {view === "diagram" ? "Diagram" : "Tables"}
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
              Schema ({displayTables.length})
            </button>
          </div>
        ) : null}

        <div className="relative flex min-h-0 flex-1">
          {!isDesktop ? (
            <div className="min-h-0 min-w-0 flex-1">
              {mobilePane === "main" ? mainPane : renderSchemaSidebar(false)}
            </div>
          ) : (
            <Group
              orientation="horizontal"
              className="h-full min-h-0 min-w-0 flex-1"
            >
              <ResizablePanel minSize={200}>{mainPane}</ResizablePanel>

              <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

              <ResizablePanel
                panelRef={schemaPanelRef}
                defaultSize={schemaCollapsed ? 32 : 264}
                minSize={160}
                maxSize={380}
                collapsible
                collapsedSize={32}
                onResize={handleResize}
              >
                {renderSchemaSidebar(schemaCollapsed, toggleSchemaPanel)}
              </ResizablePanel>
            </Group>
          )}
          <ContextualAssistantDrawer
            context={{
              page: "schema",
              open: assistantOpen,
              onClose: () => setAssistantOpen(false),
              dialect: activeDialect,
              engineName: activeEngineName,
              databaseName: activeDataset?.name ?? activeDatasetId ?? null,
              getSchemaSummary: () => displayTables,
              schema: {
                selectedTable,
                viewMode: view,
              },
            }}
          />
        </div>
      </div>
    </PageShell>
  );
}

function EmptyDatabases({
  activeDatabaseName,
}: {
  activeDatabaseName: string | null;
}): React.ReactElement {
  return (
    <Empty className="min-w-0 flex-1 border-0">
      <EmptyHeader>
        <EmptyMedia>
          <Network />
        </EmptyMedia>
        <EmptyTitle>
          {activeDatabaseName
            ? `Database "${activeDatabaseName}" has 0 tables`
            : "No tables or database active"}
        </EmptyTitle>
        <EmptyDescription>
          {activeDatabaseName
            ? "Create tables in Editor or switch to another database from the Schema sidebar."
            : "Select a database from the Schema sidebar, import a pack from the Data Hub, or create one using New database."}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
