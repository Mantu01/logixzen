"use client";

import { useMemo } from "react";
import {
  Group,
  Panel as ResizablePanel,
  Separator,
} from "react-resizable-panels";
import type { Dataset } from "@logixzen/shared/content";
import type { TableInfo } from "@/shared/desktop-api";
import type { EngineOptionId } from "@/shared/engines";
import { isDatasetForEngine } from "@/lib/dataset-from-sql";
import { SchemaPanel as SharedSchemaPanel } from "@logixzen/ui/components/schema-panel";

interface SchemaPanelProps {
  tables: TableInfo[];
  activeTable: string | null;
  onSelectTable: (table: string) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  databases?: Dataset[];
  activeDatasetId?: string | null;
  activeOptionId?: EngineOptionId;
  onSelectDatabase?: (datasetId: string) => void;
  side?: "left" | "right";
  showColumns?: boolean;
}

export function SchemaPanel({
  databases,
  activeOptionId = "sqlite",
  ...rest
}: SchemaPanelProps): React.ReactElement {
  const mappedDatabases = useMemo(
    () =>
      databases?.map((dataset) => ({
        id: dataset.id,
        name: dataset.name,
        engineId: dataset.engineId,
        compatible: isDatasetForEngine(dataset, activeOptionId),
      })),
    [databases, activeOptionId],
  );

  return (
    <SharedSchemaPanel
      {...rest}
      databases={mappedDatabases}
      renderDatabaseSplit={(databasesSection, tablesSection) => (
        <Group
          id="schema-sidebar-split"
          orientation="vertical"
          defaultLayout={{ databases: 28, tables: 72 }}
          className="min-h-0 flex-1"
        >
          <ResizablePanel
            id="databases"
            defaultSize="28%"
            minSize="18%"
            maxSize="62%"
          >
            {databasesSection}
          </ResizablePanel>

          <Separator className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center border-y border-border bg-surface-alt/70 transition-colors hover:bg-primary/15">
            <span className="h-0.5 w-8 bg-border transition-colors group-hover:bg-primary" />
          </Separator>

          <ResizablePanel
            id="tables"
            defaultSize="72%"
            minSize="38%"
            maxSize="82%"
          >
            {tablesSection}
          </ResizablePanel>
        </Group>
      )}
    />
  );
}
