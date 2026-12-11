"use client";

import * as React from "react";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Link2,
  Table2,
} from "lucide-react";
import { cn } from "../lib/utils";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

export interface StudioGridColumn {
  name: string;
  type: string;
  primaryKey: boolean;
  notNull: boolean;
  foreignKey?: { table: string; to: string } | null;
}

export interface StudioGridSort {
  column: string;
  direction: "asc" | "desc";
}

export interface StudioCellSelection {
  rowIndex: number;
  column: string;
  value: unknown;
}

function formatCellText(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function isNumericValue(value: unknown, sqlType: string): boolean {
  if (typeof value === "number" || typeof value === "bigint") return true;
  return /^(int|integer|bigint|smallint|tinyint|decimal|numeric|float|double|real|number|serial|bigserial)/i.test(
    sqlType.trim(),
  );
}

export function StudioDataGrid({
  columns,
  rows,
  totalRows,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  sort,
  onSort,
  selectedRows,
  onToggleRow,
  onToggleAllRows,
  selectedCell,
  onSelectCell,
  loading = false,
  emptyTitle = "No rows match the current view",
  emptyHint = "Adjust filters or insert a new row.",
}: {
  columns: StudioGridColumn[];
  rows: Array<Record<string, unknown>>;
  totalRows: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  sort: StudioGridSort | null;
  onSort: (column: string) => void;
  selectedRows: Set<number>;
  onToggleRow: (rowIndex: number) => void;
  onToggleAllRows: () => void;
  selectedCell: StudioCellSelection | null;
  onSelectCell: (selection: StudioCellSelection) => void;
  loading?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
}): React.ReactElement {
  const [colWidths, setColWidths] = useState<Record<string, number>>({});

  const startColResize = (
    columnName: string,
    event: React.PointerEvent<HTMLDivElement>,
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const headerCell = event.currentTarget.parentElement;
    const initialWidth =
      colWidths[columnName] ??
      Math.max(120, headerCell?.getBoundingClientRect().width ?? 160);

    const onMove = (moveEvent: PointerEvent): void => {
      const next = Math.max(96, Math.min(520, initialWidth + (moveEvent.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [columnName]: next }));
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const clampedPage = Math.min(page, totalPages);
  const startRow = totalRows === 0 ? 0 : (clampedPage - 1) * pageSize + 1;
  const endRow = Math.min(totalRows, (clampedPage - 1) * pageSize + rows.length);
  const allSelected = rows.length > 0 && rows.every((_, index) => selectedRows.has(index));

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left font-mono text-[12px]">
          <thead className="sticky top-0 z-10 bg-surface-alt">
            <tr>
              <th className="w-9 border-r border-b border-border bg-surface-alt px-2.5 py-2 text-center">
                <div className="flex items-center justify-center">
                  <Checkbox
                    checked={allSelected}
                    aria-label="Select all visible rows"
                    onCheckedChange={() => onToggleAllRows()}
                    disabled={rows.length === 0}
                  />
                </div>
              </th>
              <th className="w-12 border-r border-b border-border bg-surface-alt px-2.5 py-2 text-right text-[10px] font-medium uppercase tracking-wider text-muted-dim">
                #
              </th>
              {columns.map((column) => {
                const isSorted = sort?.column === column.name;
                const width = colWidths[column.name];
                return (
                  <th
                    key={column.name}
                    aria-sort={
                      isSorted
                        ? sort.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    style={width !== undefined ? { width, minWidth: width } : undefined}
                    className="group relative min-w-[140px] border-r border-b border-border bg-surface-alt px-3 py-1.5 align-top font-normal"
                  >
                    <button
                      type="button"
                      onClick={() => onSort(column.name)}
                      className="flex w-full items-center justify-between gap-2 text-left transition-colors hover:text-foreground"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {column.primaryKey ? (
                          <KeyRound className="size-3 shrink-0 text-primary" />
                        ) : column.foreignKey ? (
                          <Link2 className="size-3 shrink-0 text-muted" />
                        ) : null}
                        <span className="truncate font-semibold text-foreground">
                          {column.name}
                        </span>
                      </span>
                      <span className="shrink-0 text-muted-dim">
                        {isSorted ? (
                          sort.direction === "asc" ? (
                            <ArrowUp className="size-3 text-primary" />
                          ) : (
                            <ArrowDown className="size-3 text-primary" />
                          )
                        ) : (
                          <ArrowUpDown className="size-3 opacity-0 transition-opacity group-hover:opacity-70" />
                        )}
                      </span>
                    </button>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-muted-dim">
                      <span className="truncate">{column.type || "TEXT"}</span>
                      {column.notNull ? <span>NN</span> : null}
                      {column.foreignKey ? (
                        <span className="truncate text-primary/80">
                          {column.foreignKey.table}.{column.foreignKey.to}
                        </span>
                      ) : null}
                    </div>
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      onPointerDown={(event) => startColResize(column.name, event)}
                      className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize transition-colors hover:bg-primary/60"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 2}
                  className="px-6 py-16 text-center font-sans"
                >
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-1.5">
                    <Table2 className="size-6 text-muted-dim" />
                    <p className="text-[13px] font-medium text-foreground">
                      {emptyTitle}
                    </p>
                    <p className="text-[11.5px] text-muted-dim">{emptyHint}</p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => {
                const isChecked = selectedRows.has(rowIndex);
                const rowNumber = (clampedPage - 1) * pageSize + rowIndex + 1;
                return (
                  <tr
                    key={rowIndex}
                    data-selected={isChecked || undefined}
                    className={cn(
                      "transition-colors hover:bg-surface-hover/70",
                      isChecked && "bg-primary/10 hover:bg-primary/15",
                    )}
                  >
                    <td className="border-r border-b border-border/70 px-2.5 py-1.5 text-center">
                      <div className="flex items-center justify-center">
                        <Checkbox
                          checked={isChecked}
                          aria-label={`Select row ${rowNumber}`}
                          onCheckedChange={() => onToggleRow(rowIndex)}
                        />
                      </div>
                    </td>
                    <td className="border-r border-b border-border/70 px-2.5 py-1.5 text-right text-[10.5px] tabular-nums text-muted-dim">
                      {rowNumber}
                    </td>
                    {columns.map((column) => {
                      const raw = row[column.name];
                      const isNull = raw === null || raw === undefined;
                      const numeric = !isNull && isNumericValue(raw, column.type);
                      const isCellActive =
                        selectedCell?.rowIndex === rowIndex &&
                        selectedCell.column === column.name;
                      return (
                        <td
                          key={column.name}
                          onClick={() =>
                            onSelectCell({
                              rowIndex,
                              column: column.name,
                              value: raw,
                            })
                          }
                          className={cn(
                            "max-w-[320px] cursor-pointer truncate border-r border-b border-border/70 px-3 py-1.5 align-middle",
                            numeric && "text-right tabular-nums",
                            isCellActive && "bg-primary/15 outline-1 -outline-offset-1 outline-primary",
                          )}
                        >
                          {isNull ? (
                            <span className="inline-block border border-border/70 bg-surface-alt px-1.5 py-0.5 text-[10px] italic text-muted-dim">
                              NULL
                            </span>
                          ) : typeof raw === "boolean" ? (
                            <span
                              className={cn(
                                "inline-block border px-1.5 py-0.5 text-[10px] uppercase",
                                raw
                                  ? "border-success/40 bg-success/10 text-success"
                                  : "border-border bg-surface-alt text-muted-dim",
                              )}
                            >
                              {String(raw)}
                            </span>
                          ) : (
                            <span className="text-foreground">
                              {formatCellText(raw)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {loading ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-background/55">
          <div className="flex items-center gap-2 border border-border bg-surface px-3 py-1.5 font-mono text-[11px] text-foreground">
            <Spinner className="size-3.5 text-primary" />
            Loading rows…
          </div>
        </div>
      ) : null}

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-alt px-3 py-1.5 text-[11px] text-muted">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span>
            {totalRows === 0
              ? "0 rows"
              : `${startRow.toLocaleString()}–${endRow.toLocaleString()} of ${totalRows.toLocaleString()} rows`}
          </span>
          {selectedRows.size > 0 ? (
            <span className="border-l border-border pl-2 text-primary">
              {selectedRows.size} selected
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-muted-dim">Rows</span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger size="sm" className="h-6 border-border bg-surface px-2 font-mono text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {[25, 50, 100, 250].map((size) => (
                    <SelectItem key={size} value={String(size)} className="font-mono text-[11px]">
                      {size}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              aria-label="Previous page"
              disabled={clampedPage <= 1 || loading}
              onClick={() => onPageChange(clampedPage - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-16 text-center font-mono text-[11px] tabular-nums">
              {clampedPage} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              aria-label="Next page"
              disabled={clampedPage >= totalPages || loading}
              onClick={() => onPageChange(clampedPage + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
