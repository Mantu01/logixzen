"use client";

import * as React from "react";
import { useMemo } from "react";
import { Search } from "lucide-react";
import { cn } from "../lib/utils";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./ui/input-group";

export interface InspectorColumnItem {
  name: string;
  type: string;
  primaryKey: boolean;
  notNull: boolean;
}

export interface InspectorForeignKeyItem {
  from: string;
  table: string;
  to: string;
}

export interface InspectorTableItem {
  name: string;
  primaryKey?: string[];
  columns: InspectorColumnItem[];
  foreignKeys: InspectorForeignKeyItem[];
  sampleRows: Array<Record<string, unknown>>;
}

export function TableInspector({
  tables,
  selected,
  search,
  onSearch,
  onSelect,
  headerAction,
  hideTableSelector = false,
}: {
  tables: InspectorTableItem[];
  selected: string | null;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (name: string) => void;
  headerAction?: React.ReactNode;
  hideTableSelector?: boolean;
}): React.ReactElement {
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term === ""
      ? tables
      : tables.filter((table) => table.name.toLowerCase().includes(term));
  }, [tables, search]);

  const current =
    tables.find((table) => table.name === selected) ?? tables[0] ?? null;

  if (!current) {
    return (
      <div className="flex h-full flex-1 items-center justify-center p-6 text-[12px] text-muted-dim">
        Select a table to inspect columns and sample rows.
      </div>
    );
  }

  const pkList =
    current.primaryKey && current.primaryKey.length > 0
      ? current.primaryKey
      : current.columns.filter((c) => c.primaryKey).map((c) => c.name);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {!hideTableSelector ? (
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-1">
          <InputGroup className="h-6 w-40 bg-transparent sm:w-48">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Filter tables"
              aria-label="Filter tables"
              className="h-6 text-[11.5px]"
            />
          </InputGroup>
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:justify-end">
            {visible.slice(0, 12).map((table) => (
              <button
                key={table.name}
                type="button"
                onClick={() => onSelect(table.name)}
                className={cn(
                  "h-6 shrink-0 border px-2 font-mono text-[10.5px] transition-colors",
                  table.name === current.name
                    ? "border-primary bg-primary/12 text-foreground"
                    : "border-border text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                {table.name}
              </button>
            ))}
          </div>
          {headerAction}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-4xl flex-col gap-5">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-mono text-[15px] font-semibold text-foreground">
              {current.name}
            </h2>
            {pkList.length > 0 ? (
              <p className="mt-0.5 font-mono text-[11px] text-muted-dim">
                primary key: {pkList.join(", ")}
              </p>
            ) : null}
          </div>

          <section>
            <div className="section-label mb-1.5">Columns</div>
            <div className="overflow-x-auto border border-border bg-surface">
              <table className="w-full border-collapse font-mono text-[11.5px]">
                <thead>
                  <tr className="border-b border-border bg-surface-alt">
                    <th className="border-r border-border px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted">
                      Column
                    </th>
                    <th className="border-r border-border px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted">
                      Type
                    </th>
                    <th className="border-r border-border px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted">
                      Constraints
                    </th>
                    <th className="px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted">
                      References
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {current.columns.map((column) => {
                    const fk = current.foreignKeys.find(
                      (relation) => relation.from === column.name,
                    );
                    const constraints = [
                      column.primaryKey ? "PRIMARY KEY" : null,
                      column.notNull ? "NOT NULL" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr
                        key={column.name}
                        className="border-b border-border last:border-b-0 odd:bg-surface even:bg-surface-alt/35 hover:bg-surface-hover/60"
                      >
                        <td className="border-r border-border px-3 py-1.5 font-medium text-foreground">
                          {column.name}
                        </td>
                        <td className="border-r border-border px-3 py-1.5 text-muted">
                          {column.type || "TEXT"}
                        </td>
                        <td className="border-r border-border px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-dim">
                          {constraints || "—"}
                        </td>
                        <td className="px-3 py-1.5 text-[11px]">
                          {fk ? (
                            <button
                              type="button"
                              onClick={() => onSelect(fk.table)}
                              className="text-primary hover:underline"
                            >
                              → {fk.table}.{fk.to}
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
          </section>

          {current.sampleRows.length > 0 ? (
            <section>
              <div className="section-label mb-1.5">Sample rows</div>
              <div className="overflow-x-auto border border-border bg-surface">
                <table className="w-full border-separate border-spacing-0 font-mono text-[11px]">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-surface-alt">
                      {current.columns.map((column) => (
                        <th
                          key={column.name}
                          className="border-r border-b border-border px-2.5 py-1.5 text-left font-semibold text-foreground last:border-r-0"
                        >
                          {column.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {current.sampleRows.map((row, index) => (
                      <tr
                        key={index}
                        className="odd:bg-surface even:bg-surface-alt/35 hover:bg-surface-hover/60"
                      >
                        {current.columns.map((column) => {
                          const cell = row[column.name];
                          return (
                            <td
                              key={column.name}
                              className={cn(
                                "max-w-[200px] truncate border-r border-b border-border px-2.5 py-1.5 last:border-r-0",
                                typeof cell === "number" && "numeric text-right",
                              )}
                            >
                              {cell === null || cell === undefined ? (
                                <span className="border border-border bg-surface-alt px-1 py-px text-[9.5px] uppercase tracking-wider text-muted-dim">
                                  NULL
                                </span>
                              ) : (
                                String(cell)
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
