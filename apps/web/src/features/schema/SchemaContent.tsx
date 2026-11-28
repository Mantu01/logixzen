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
  Grid2x2,
  Network,
  PanelRight,
  Play,
  Upload,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { SchemaPanel } from "@logixzen/ui/components/schema-panel";
import { TableInspector } from "@logixzen/ui/components/table-inspector";
import { Button } from "@logixzen/ui/components/ui/button";
import { cn } from "@logixzen/ui/lib/utils";
import { ImportDialog } from "@/components/import/ImportDialog";
import SchemaDiagram from "@/components/schema/SchemaDiagram";
import { useSqlStore } from "@/sql/useSqlStore";
import { inferRelations, useSchemaStore } from "@/stores/useSchemaStore";

export function SchemaContent(): React.ReactElement {
  const router = useRouter();
  const schema = useSqlStore((s) => s.schema);
  const selectedTable = useSchemaStore((s) => s.selectedTable);
  const searchQuery = useSchemaStore((s) => s.searchQuery);
  const setSelectedTable = useSchemaStore((s) => s.setSelectedTable);
  const setSearchQuery = useSchemaStore((s) => s.setSearchQuery);
  const activeTab = useSchemaStore((s) => s.activeTab);
  const setActiveTab = useSchemaStore((s) => s.setActiveTab);

  const [importOpen, setImportOpen] = useState(false);
  const [schemaCollapsed, setSchemaCollapsed] = useState(false);
  const [mobileSchemaOpen, setMobileSchemaOpen] = useState(false);
  const schemaCollapsedRef = useRef(false);
  const schemaPanelRef = usePanelRef();

  const tables = useMemo(() => schema ?? [], [schema]);
  const relations = useMemo(() => inferRelations(tables), [tables]);

  const effectiveTableName =
    selectedTable && tables.some((t) => t.name === selectedTable)
      ? selectedTable
      : (tables[0]?.name ?? null);

  const toggleSchemaPanel = (): void => {
    const panel = schemaPanelRef.current;
    if (!panel) {
      setSchemaCollapsed((p) => !p);
      return;
    }
    if (panel.isCollapsed()) {
      panel.expand();
      schemaCollapsedRef.current = false;
      setSchemaCollapsed(false);
    } else {
      panel.collapse();
      schemaCollapsedRef.current = true;
      setSchemaCollapsed(true);
    }
  };

  const handleRunSelect = (name: string): void => {
    router.push(`/playground?sql=${encodeURIComponent(`SELECT * FROM "${name}"`)}`);
  };

  const mainView =
    tables.length === 0 ? (
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <Network className="size-8 text-muted-dim" />
        <div>
          <p className="text-[13px] font-medium">No tables or database active</p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] text-muted-dim">
            Import a schema file or open SQL Editor to initialize tables.
          </p>
        </div>
      </div>
    ) : activeTab === "diagram" ? (
      <div className="flex h-full min-h-0 flex-1 flex-col bg-editor">
        <SchemaDiagram tables={tables} relations={relations} />
      </div>
    ) : (
      <TableInspector
        tables={tables}
        selected={effectiveTableName}
        search={searchQuery}
        onSearch={setSearchQuery}
        onSelect={setSelectedTable}
        headerAction={
          effectiveTableName ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 shrink-0 border-border text-[10.5px]"
              onClick={() => handleRunSelect(effectiveTableName)}
            >
              <Play data-icon="inline-start" />
              SELECT *
            </Button>
          ) : null
        }
      />
    );

  return (
    <PageShell
      title="Schema"
      subtitle={`SQLite WASM · ${tables.length} tables`}
      actions={
        <div className="flex items-center gap-1.5">
          <div className="flex border border-border">
            <button
              type="button"
              onClick={() => setActiveTab("diagram")}
              aria-pressed={activeTab === "diagram"}
              className={cn(
                "flex h-7 items-center gap-1.5 px-2.5 text-[11.5px] transition-colors",
                activeTab === "diagram"
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
              )}
            >
              <Network className="size-3.5" />
              ER diagram
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("explorer")}
              aria-pressed={activeTab === "explorer"}
              className={cn(
                "flex h-7 items-center gap-1.5 px-2.5 text-[11.5px] transition-colors",
                activeTab === "explorer"
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
              )}
            >
              <Grid2x2 className="size-3.5" />
              Tables
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px] md:hidden"
            onClick={() => setMobileSchemaOpen((prev) => !prev)}
          >
            <PanelRight data-icon="inline-start" />
            Tables
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setImportOpen(true)}
          >
            <Upload data-icon="inline-start" />
            <span className="hidden sm:inline">Import</span>
          </Button>
        </div>
      }
      bodyClassName="flex flex-col overflow-hidden"
    >
      <div className="flex min-h-0 flex-1 flex-col md:hidden">
        {mobileSchemaOpen ? (
          <SchemaPanel
            tables={tables}
            activeTable={effectiveTableName}
            onSelectTable={(name) => {
              setSelectedTable(name);
              setMobileSchemaOpen(false);
            }}
          />
        ) : (
          mainView
        )}
      </div>

      <div className="hidden min-h-0 flex-1 md:flex">
        <Group orientation="horizontal" id="schema-split" className="h-full min-h-0">
          <Panel id="canvas" minSize={300}>
            <div className="flex h-full min-h-0">{mainView}</div>
          </Panel>
          <Separator className="w-px bg-border transition-colors hover:bg-primary/50" />
          <Panel
            id="schema"
            panelRef={schemaPanelRef}
            defaultSize={264}
            minSize={210}
            maxSize={380}
            collapsible
            collapsedSize={32}
            onResize={(size: PanelSize) => {
              const collapsed =
                schemaPanelRef.current?.isCollapsed() ?? size.inPixels <= 40;
              if (collapsed !== schemaCollapsedRef.current) {
                schemaCollapsedRef.current = collapsed;
                setSchemaCollapsed(collapsed);
              }
            }}
          >
            <SchemaPanel
              side="right"
              tables={tables}
              activeTable={effectiveTableName}
              onSelectTable={setSelectedTable}
              collapsed={schemaCollapsed}
              onToggleCollapsed={toggleSchemaPanel}
            />
          </Panel>
        </Group>
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </PageShell>
  );
}
