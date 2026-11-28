"use client";

import * as React from "react";
import { useMemo } from "react";
import { Search } from "lucide-react";
import { cn } from "../lib/utils";
import { Input } from "./ui/input";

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
}: {
  tables: InspectorTableItem[];
  selected: string | null;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (name: string) => void;
  headerAction?: React.ReactNode;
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
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-1">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-1.5 size-3 text-muted-dim" />
          <Input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Filter tables"
            aria-label="Filter tables"
            className="h-6 w-40 bg-transparent pl-6 text-[11.5px] sm:w-48"
          />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:justify-end">
          {visible.slice(0, 12).map((table) => (
            <button
              key={table.name}
              type="button"
              onClick={() => onSelect(table.name)}
              className={cn(
                "h-6 shrink-0 border px-2 font-mono text-[10.5px] transition-colors",
                table.name === current.name
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border text-muted-dim hover:text-foreground",
              )}
            >
              {table.name}
            </button>
          ))}
        </div>
        {headerAction}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <div>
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
            <div className="border border-border bg-surface">
              {current.columns.map((column, index) => {
                const fk = current.foreignKeys.find(
                  (relation) => relation.from === column.name,
                );
                return (
                  <div
                    key={column.name}
                    className={cn(
                      "flex min-h-8 flex-wrap items-center gap-2 px-3 py-1 font-mono text-[11.5px] sm:gap-3",
                      index % 2 === 1 && "bg-surface-alt/60",
                    )}
                  >
                    <span className="min-w-32 flex-1 truncate font-medium sm:flex-none sm:w-44">
                      {column.name}
                    </span>
                    <span className="text-muted-dim">
                      {column.type || "TEXT"}
                    </span>
                    <span className="text-[9.5px] uppercase text-muted-dim">
                      {column.primaryKey ? "PK" : ""}{" "}
                      {column.notNull ? "NOT NULL" : ""}
                    </span>
                    {fk ? (
                      <button
                        type="button"
                        onClick={() => onSelect(fk.table)}
                        className="ml-auto text-[10.5px] text-primary hover:underline"
                      >
                        → {fk.table}.{fk.to}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>

          {current.sampleRows.length > 0 ? (
            <section>
              <div className="section-label mb-1.5">Sample rows</div>
              <div className="overflow-x-auto border border-border bg-surface">
                <table className="w-full font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-border bg-surface-alt">
                      {current.columns.map((column) => (
                        <th
                          key={column.name}
                          className="px-2.5 py-1.5 text-left font-medium text-muted-dim"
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
                        className="border-b border-border/60 last:border-0"
                      >
                        {current.columns.map((column) => (
                          <td
                            key={column.name}
                            className="max-w-[180px] truncate px-2.5 py-1.5"
                          >
                            {row[column.name] === null ||
                            row[column.name] === undefined ? (
                              <span className="text-muted-dim">NULL</span>
                            ) : (
                              String(row[column.name])
                            )}
                          </td>
                        ))}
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
