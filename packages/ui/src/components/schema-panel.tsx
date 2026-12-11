"use client";

import { useMemo, useState } from "react";
import {
  ChevronRight,
  Database,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Table2,
} from "lucide-react";
import { cn } from "../lib/utils";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export interface SchemaColumnItem {
  name: string;
  type: string;
  primaryKey: boolean;
}

export interface SchemaForeignKeyItem {
  from: string;
  table: string;
  to: string;
}

export interface SchemaTableItem {
  name: string;
  columns: SchemaColumnItem[];
  foreignKeys: SchemaForeignKeyItem[];
}

export interface SchemaDatasetItem {
  id: string;
  name: string;
  engineId?: string;
  compatible?: boolean;
}

interface SchemaPanelProps {
  tables: SchemaTableItem[];
  activeTable: string | null;
  onSelectTable: (table: string) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  databases?: SchemaDatasetItem[];
  activeDatasetId?: string | null;
  onSelectDatabase?: (datasetId: string) => void;
  renderDatabaseSplit?: (
    databasesSection: React.ReactNode,
    tablesSection: React.ReactNode,
  ) => React.ReactNode;
  side?: "left" | "right";
  showColumns?: boolean;
}

export function SchemaPanel({
  tables,
  activeTable,
  onSelectTable,
  collapsed = false,
  onToggleCollapsed,
  databases,
  activeDatasetId,
  onSelectDatabase,
  renderDatabaseSplit,
  side = "right",
  showColumns = true,
}: SchemaPanelProps): React.ReactElement {
  const [search, setSearch] = useState("");
  const [expandedTable, setExpandedTable] = useState<string | null>(
    activeTable,
  );
  const [userToggled, setUserToggled] = useState(false);

  const tableNames = useMemo(
    () => new Set(tables.map((table) => table.name)),
    [tables],
  );

  const openTable = useMemo(() => {
    if (userToggled) {
      return expandedTable !== null && tableNames.has(expandedTable)
        ? expandedTable
        : null;
    }
    if (activeTable !== null && tableNames.has(activeTable)) {
      return activeTable;
    }
    return expandedTable !== null && tableNames.has(expandedTable)
      ? expandedTable
      : null;
  }, [userToggled, expandedTable, activeTable, tableNames]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term === "") return tables;
    return tables.filter(
      (table) =>
        table.name.toLowerCase().includes(term) ||
        (showColumns &&
          table.columns.some((column) =>
            column.name.toLowerCase().includes(term),
          )),
    );
  }, [tables, search, showColumns]);

  const toggle = (name: string): void => {
    setUserToggled(true);
    setExpandedTable((previous) => (previous === name ? null : name));
  };

  const OpenIcon = side === "left" ? PanelLeftOpen : PanelRightOpen;
  const CloseIcon = side === "left" ? PanelLeftClose : PanelRightClose;

  if (collapsed) {
    return (
      <div className="flex h-full flex-col items-center gap-2 bg-surface pt-2">
        {onToggleCollapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Open schema panel"
                onClick={onToggleCollapsed}
                className="flex size-7 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <OpenIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side={side === "left" ? "right" : "left"}>
              Expand Schema sidebar
            </TooltipContent>
          </Tooltip>
        ) : null}
        <span className="rotate-90 font-mono text-[10px] uppercase tracking-widest text-muted-dim">
          Schema
        </span>
      </div>
    );
  }

  const tablesSection = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-border p-1.5">
        <InputGroup className="h-7 border-0 bg-transparent">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={showColumns ? "Search tables and columns" : "Search tables"}
            aria-label={showColumns ? "Search schema" : "Search tables"}
            className="h-7 text-[11.5px]"
          />
        </InputGroup>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-muted-dim">
            {tables.length === 0 ? "No tables in this database" : "No matches"}
          </p>
        ) : null}
        {filtered.map((table) => {
          const open = showColumns && openTable === table.name;
          const selected = activeTable === table.name;
          return (
            <div key={table.name}>
              <div
                className={cn(
                  "flex h-7 items-center text-[12px] transition-colors hover:bg-surface-hover",
                  selected && "bg-accent text-accent-foreground",
                )}
              >
                {showColumns ? (
                  <button
                    type="button"
                    aria-label={
                      open ? `Collapse ${table.name}` : `Expand ${table.name}`
                    }
                    aria-expanded={open}
                    onClick={() => toggle(table.name)}
                    className="flex size-6 shrink-0 items-center justify-center"
                  >
                    <ChevronRight
                      className={cn(
                        "size-3 shrink-0 text-muted-dim transition-transform duration-150",
                        open && "rotate-90",
                      )}
                    />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (showColumns) {
                      setUserToggled(true);
                      setExpandedTable(table.name);
                    }
                    onSelectTable(table.name);
                  }}
                  className={cn(
                    "flex h-7 min-w-0 flex-1 items-center gap-1.5 pr-2 text-left",
                    !showColumns && "pl-2",
                  )}
                >
                  <Table2
                    className={cn(
                      "size-3 shrink-0",
                      selected ? "text-primary" : "text-muted-dim",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate font-mono">
                    {table.name}
                  </span>
                  <span className="numeric shrink-0 text-[9.5px] text-muted-dim">
                    {table.columns.length}
                  </span>
                </button>
              </div>
              {open ? (
                <div className="animate-fade-in pb-1">
                  {table.columns.map((column) => {
                    const fk = table.foreignKeys.find(
                      (relation) => relation.from === column.name,
                    );
                    return (
                      <div
                        key={column.name}
                        className="flex h-6 items-center gap-2 pl-8 pr-2 text-[11px] text-muted hover:bg-surface-hover/50"
                      >
                        <span
                          className={cn(
                            "size-1 shrink-0",
                            column.primaryKey
                              ? "bg-warning"
                              : fk
                                ? "bg-primary"
                                : "bg-border",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate font-mono text-foreground/85">
                          {column.name}
                        </span>
                        <span className="shrink-0 font-mono text-[9px] uppercase text-muted-dim">
                          {column.type}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );

  const databasesSection =
    databases && onSelectDatabase ? (
      <div className="flex h-full min-h-0 flex-col bg-surface-alt/40 p-1.5">
        <div className="section-label shrink-0 px-1 pb-1">Databases</div>
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {databases.length === 0 ? (
            <p className="px-1.5 py-2 text-[10.5px] text-muted-dim">
              No databases installed
            </p>
          ) : (
            databases.map((dataset) => {
              const compatible = dataset.compatible ?? true;
              const selected = dataset.id === activeDatasetId;
              const button = (
                <button
                  key={dataset.id}
                  type="button"
                  disabled={!compatible}
                  onClick={() => compatible && onSelectDatabase(dataset.id)}
                  className={cn(
                    "flex h-6 w-full shrink-0 items-center gap-1.5 border px-1.5 text-left text-[11px] transition-colors",
                    selected
                      ? "border-primary/50 bg-primary/10 font-medium text-foreground"
                      : compatible
                        ? "border-transparent text-muted hover:bg-surface-hover hover:text-foreground"
                        : "cursor-not-allowed border-transparent text-muted-dim opacity-45",
                  )}
                >
                  <Database className="size-3 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate">{dataset.name}</span>
                  {dataset.engineId ? (
                    <span className="font-mono text-[9px] uppercase text-muted-dim">
                      {dataset.engineId}
                    </span>
                  ) : null}
                  {selected ? (
                    <span
                      className="size-1.5 shrink-0 bg-success"
                      aria-label="active database"
                    />
                  ) : null}
                </button>
              );

              return compatible ? (
                button
              ) : (
                <Tooltip key={dataset.id}>
                  <TooltipTrigger asChild>
                    <span className="block">{button}</span>
                  </TooltipTrigger>
                  <TooltipContent side={side === "left" ? "right" : "left"}>
                    Created for {dataset.engineId}. Switch engine to open.
                  </TooltipContent>
                </Tooltip>
              );
            })
          )}
        </div>
      </div>
    ) : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-border pl-2.5 pr-1.5">
        <div className="flex items-center gap-1.5">
          <span className="section-label">Schema</span>
          <span className="numeric text-[9.5px] text-muted-dim">
            {tables.length}
          </span>
        </div>
        {onToggleCollapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Close schema panel"
                onClick={onToggleCollapsed}
                className="flex size-6 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <CloseIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side={side === "left" ? "right" : "left"}>
              Collapse Schema sidebar
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>

      {databasesSection ? (
        renderDatabaseSplit ? (
          renderDatabaseSplit(databasesSection, tablesSection)
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="max-h-36 shrink-0 border-b border-border">
              {databasesSection}
            </div>
            <div className="min-h-0 flex-1">{tablesSection}</div>
          </div>
        )
      ) : (
        tablesSection
      )}
    </div>
  );
}
