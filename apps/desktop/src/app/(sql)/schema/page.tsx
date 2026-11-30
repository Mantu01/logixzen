"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";
import {
  Grid2x2,
  Network,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { TableInfo } from "@/shared/desktop-api";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import { NewDatabaseDialog } from "@/components/databases/new-database-dialog";
import { SchemaPanel } from "@/components/playground/SchemaPanel";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import {
  isDatasetForEngine,
  tablesFromDataset,
} from "@/lib/dataset-from-sql";
import { dialectLabel } from "@/lib/sql-editor";
import { cn } from "@logixzen/ui/lib/utils";

const ErDiagram = dynamic(
  () => import("@/features/schema/er-diagram").then((m) => m.ErDiagram),
  { ssr: false },
);

type ViewMode = "diagram" | "tables";

const SCHEMA_COLLAPSED_KEY = "logixzen.schemaPanel.collapsed";

export default function SchemaPage(): React.ReactElement {
  const databases = usePackStore((state) => state.databases);
  const hydrated = usePackStore((state) => state.hydrated);

  const schema = useSqlStore((state) => state.schema);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const isLoading = useSqlStore((state) => state.isLoading);
  const error = useSqlStore((state) => state.error);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const syncCreatedDataset = useSqlStore((state) => state.syncCreatedDataset);
  const dropDatabase = useSqlStore((state) => state.dropDatabase);
  const reseed = useSqlStore((state) => state.reseed);

  const [view, setView] = useState<ViewMode>("diagram");
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const {
    panelRef: schemaPanelRef,
    collapsed: schemaCollapsed,
    toggle: toggleSchemaPanel,
    handleResize,
  } = usePanelCollapse(SCHEMA_COLLAPSED_KEY);

  const activeDataset = useMemo(
    () =>
      databases.find(
        (item) =>
          item.id === activeDatasetId &&
          isDatasetForEngine(item, activeOptionId),
      ) ?? null,
    [databases, activeDatasetId, activeOptionId],
  );

  const displayTables = useMemo<TableInfo[]>(() => {
    if (isInitialized) return schema;
    if (activeDataset) return tablesFromDataset(activeDataset);
    return [];
  }, [schema, isInitialized, activeDataset]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSchemaPanel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSchemaPanel]);

  return (
    <PageShell
      title="Schema"
      subtitle={
        activeDataset
          ? `${activeDataset.name} · ${dialectLabel(activeDialect)} · ${displayTables.length} tables`
          : isInitialized
            ? `${activeEngineName} · ${displayTables.length} tables`
            : hydrated
              ? `${dialectLabel(activeDialect)} · No database selected`
              : undefined
      }
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex border border-border">
            <ViewTab
              active={view === "diagram"}
              onClick={() => setView("diagram")}
              icon={<Network className="size-3.5" />}
              label="ER diagram"
            />
            <ViewTab
              active={view === "tables"}
              onClick={() => setView("tables")}
              icon={<Grid2x2 className="size-3.5" />}
              label="Tables"
            />
          </div>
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
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
          <NewDatabaseDialog
            disabled={!engineInstalled}
            onCreate={async (dataset) => {
              await syncCreatedDataset(dataset);
            }}
          />
        </div>
      }
      bodyClassName="overflow-hidden"
    >
      <div className="relative flex h-full min-h-0">
        <Group orientation="horizontal" className="h-full min-h-0 min-w-0 flex-1">
        <ResizablePanel minSize={220}>
          <div className="flex h-full min-h-0">
            {error ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6">
                <p className="max-w-md text-center font-mono text-[12px] text-error">
                  {error}
                </p>
                <Button variant="outline" size="sm" onClick={() => void reseed()}>
                  <RotateCcw data-icon="inline-start" /> Rebuild database
                </Button>
              </div>
            ) : displayTables.length === 0 && hydrated ? (
              <EmptyDatabases activeDatabaseName={activeDataset?.name ?? null} />
            ) : view === "diagram" ? (
              <div className="min-w-0 flex-1">
                <ErDiagram
                  tables={displayTables}
                  highlightTable={selectedTable}
                  onTableClick={setSelectedTable}
                />
              </div>
            ) : (
              <TableInspector
                tables={displayTables}
                selected={selectedTable}
                search={search}
                onSearch={setSearch}
                onSelect={setSelectedTable}
              />
            )}
          </div>
        </ResizablePanel>

        <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />

        <ResizablePanel
          panelRef={schemaPanelRef}
          defaultSize={schemaCollapsed ? 32 : 264}
          minSize={180}
          maxSize={380}
          collapsible
          collapsedSize={32}
          onResize={handleResize}
        >
          <SchemaPanel
            side="right"
            tables={displayTables}
            activeTable={selectedTable}
            onSelectTable={setSelectedTable}
            collapsed={schemaCollapsed}
            onToggleCollapsed={toggleSchemaPanel}
            databases={databases}
            activeDatasetId={activeDatasetId}
            activeOptionId={activeOptionId}
            onSelectDatabase={(datasetId) => void activateDataset(datasetId)}
          />
        </ResizablePanel>
        </Group>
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
    </PageShell>
  );
}

function ViewTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex h-7 items-center gap-1.5 px-2.5 text-[11.5px] transition-colors",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function EmptyDatabases({
  activeDatabaseName,
}: {
  activeDatabaseName: string | null;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <Network className="size-8 text-muted-dim" />
      <div>
        <p className="text-[13px] font-medium">
          {activeDatabaseName
            ? `Database "${activeDatabaseName}" has 0 tables`
            : "No tables or database active"}
        </p>
        <p className="mx-auto mt-1 max-w-sm text-[11.5px] text-muted-dim">
          {activeDatabaseName
            ? "Create tables in Editor or switch to another database from the Schema sidebar."
            : "Select a database from the Schema sidebar, import a pack from the Data Hub, or create one using New database."}
        </p>
      </div>
    </div>
  );
}
