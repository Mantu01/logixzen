"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import type { EngineDialect } from "@/shared/engines";
import type { ColumnInfo, TableInfo } from "@/shared/desktop-api";
import {
  buildInsertRowQuery,
  columnInputKind,
  validateColumnValue,
} from "@/lib/studio-sql";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
import { Input } from "@logixzen/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import { cn } from "@logixzen/ui/lib/utils";

type FieldMode = "default" | "null" | "value";

interface FieldState {
  mode: FieldMode;
  raw: string;
}

const MODES: Array<{ value: FieldMode; label: string }> = [
  { value: "default", label: "Default" },
  { value: "null", label: "NULL" },
  { value: "value", label: "Value" },
];

function hasDefaultValue(column: ColumnInfo): boolean {
  return (
    column.defaultValue !== null &&
    column.defaultValue !== undefined &&
    String(column.defaultValue).trim().length > 0
  );
}

function initialMode(column: ColumnInfo): FieldMode {
  if (column.autoIncrement || hasDefaultValue(column)) return "default";
  if (!column.notNull) return "null";
  return "value";
}

function initialFields(table: TableInfo): Record<string, FieldState> {
  const fields: Record<string, FieldState> = {};
  for (const column of table.columns) {
    const mode = initialMode(column);
    fields[column.name] = {
      mode,
      raw: mode === "value" && columnInputKind(column.type) === "boolean" ? "true" : "",
    };
  }
  return fields;
}

function ColumnControl({
  column,
  state,
  onChange,
}: {
  column: ColumnInfo;
  state: FieldState;
  onChange: (state: FieldState) => void;
}) {
  const kind = columnInputKind(column.type);
  const disabled = state.mode !== "value";
  const setRaw = (raw: string): void => onChange({ mode: "value", raw });

  if (kind === "boolean") {
    return (
      <Select
        value={disabled ? "" : state.raw || "true"}
        disabled={disabled}
        onValueChange={(next: string) => setRaw(next)}
      >
        <SelectTrigger size="sm" className="h-7 w-full font-mono text-[11.5px]">
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent align="start">
          <SelectItem value="true" className="font-mono text-[11.5px]">
            TRUE
          </SelectItem>
          <SelectItem value="false" className="font-mono text-[11.5px]">
            FALSE
          </SelectItem>
        </SelectContent>
      </Select>
    );
  }

  if (kind === "json" || kind === "binary") {
    return (
      <Textarea
        value={state.raw}
        disabled={disabled}
        rows={3}
        placeholder={
          disabled
            ? "—"
            : kind === "json"
              ? '{"key": "value"}'
              : "DEADBEEF (hex)"
        }
        onChange={(event) => setRaw(event.target.value)}
        className="min-h-0 resize-y bg-surface font-mono text-[11.5px]"
      />
    );
  }

  const type =
    kind === "date"
      ? "date"
      : kind === "time"
        ? "time"
        : kind === "datetime"
          ? "datetime-local"
          : kind === "integer" || kind === "decimal"
            ? "number"
            : "text";

  return (
    <Input
      type={type}
      value={state.raw}
      disabled={disabled}
      step={kind === "decimal" ? "any" : kind === "integer" ? 1 : undefined}
      placeholder={disabled ? "—" : "Value"}
      onChange={(event) => setRaw(event.target.value)}
      className="h-7 bg-surface font-mono text-[11.5px]"
    />
  );
}

export function InsertRowDialog({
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
  const [fields, setFields] = useState<Record<string, FieldState>>(() =>
    initialFields(table),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (column: string, state: FieldState): void => {
    setError(null);
    setFields((prev) => ({ ...prev, [column]: state }));
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const bridge = window.logixzen?.database;
    if (!bridge) return;

    const payload: Array<{
      column: string;
      useNull: boolean;
      raw: string;
      omit: boolean;
    }> = [];

    for (const column of table.columns) {
      const state = fields[column.name] ?? { mode: initialMode(column), raw: "" };
      if (state.mode === "default") {
        payload.push({ column: column.name, useNull: false, raw: "", omit: true });
        continue;
      }
      if (state.mode === "null") {
        if (column.notNull) {
          setError(`${column.name} is NOT NULL and cannot be set to NULL.`);
          return;
        }
        payload.push({ column: column.name, useNull: true, raw: "", omit: false });
        continue;
      }
      if (state.raw.trim().length === 0) {
        setError(`Enter a value for ${column.name}.`);
        return;
      }
      const invalid = validateColumnValue(
        columnInputKind(column.type),
        state.raw,
      );
      if (invalid !== null) {
        setError(`${column.name}: ${invalid}`);
        return;
      }
      payload.push({
        column: column.name,
        useNull: false,
        raw: state.raw,
        omit: false,
      });
    }

    setBusy(true);
    setError(null);
    try {
      const result = await bridge.execute(
        buildInsertRowQuery(table, payload, dialect),
      );
      const failure = result.find((item) => item.error !== undefined)?.error;
      if (failure !== undefined) {
        setError(failure);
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
        className="flex max-h-[85vh] max-w-xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <header className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="font-mono text-[12.5px]">
            Insert row · {table.name}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-[11px] text-muted">
            Default keeps engine-generated values. Every field is validated
            against its column type before the statement runs.
          </DialogDescription>
        </header>

        <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-surface px-4 py-1.5 text-[10px] uppercase tracking-wider text-muted-dim">
              <span>Column</span>
              <span>Input</span>
            </div>
            <div className="flex flex-col divide-y divide-border">
              {table.columns.map((column) => {
                const state = fields[column.name] ?? {
                  mode: initialMode(column),
                  raw: "",
                };
                const kind = columnInputKind(column.type);
                return (
                  <div
                    key={column.name}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-4 py-2"
                  >
                    <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-[11.5px] font-semibold text-foreground">
                          {column.name}
                        </span>
                        {column.primaryKey ? (
                          <span className="border border-primary/40 bg-primary/10 px-1 font-mono text-[9px] uppercase text-primary">
                            PK
                          </span>
                        ) : null}
                        {column.autoIncrement ? (
                          <span className="border border-border bg-surface-alt px-1 font-mono text-[9px] uppercase text-muted">
                            Auto
                          </span>
                        ) : null}
                        {column.notNull ? (
                          <span className="font-mono text-[9px] uppercase text-muted-dim">
                            Not null
                          </span>
                        ) : null}
                      </div>
                      <span className="truncate font-mono text-[10px] uppercase text-muted-dim">
                        {column.type || "TEXT"}
                        {hasDefaultValue(column) ? ` · default ${String(column.defaultValue)}` : ""}
                      </span>
                      <div className="mt-0.5 flex items-center gap-0 border border-border w-fit">
                        {MODES.map((mode) => {
                          const available =
                            mode.value === "null"
                              ? !column.notNull
                              : mode.value === "default"
                                ? !column.notNull ||
                                  column.autoIncrement ||
                                  hasDefaultValue(column)
                                : true;
                          return (
                            <button
                              key={mode.value}
                              type="button"
                              disabled={!available}
                              onClick={() => {
                                const raw =
                                  mode.value === "default" || mode.value === "null"
                                    ? ""
                                    : state.mode === "value"
                                      ? state.raw
                                      : "";
                                update(column.name, {
                                  mode: mode.value,
                                  raw:
                                    raw.length === 0 && kind === "boolean"
                                      ? "true"
                                      : raw,
                                });
                              }}
                              className={cn(
                                "h-5 px-1.5 font-mono text-[9.5px] uppercase tracking-wide transition-colors",
                                state.mode === mode.value
                                  ? "bg-accent text-accent-foreground"
                                  : "text-muted-dim hover:text-foreground",
                                !available && "cursor-not-allowed opacity-30",
                              )}
                            >
                              {mode.label}
                            </button>
                          );
                        })}
                      </div>
                      {formatHint(kind) !== null && state.mode === "value" ? (
                        <span className="font-mono text-[9.5px] text-muted-dim">
                          {formatHint(kind)}
                        </span>
                      ) : null}
                    </div>
                    <div className="w-52 pt-0.5">
                      <ColumnControl
                        column={column}
                        state={state}
                        onChange={(next) => update(column.name, next)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {error !== null ? (
            <p className="shrink-0 border-t border-error/40 bg-error/10 px-4 py-2 font-mono text-[11px] text-error">
              {error}
            </p>
          ) : null}

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? (
                <Loader2 data-icon="inline-start" className="animate-spin" />
              ) : (
                <Plus data-icon="inline-start" />
              )}
              Insert row
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function formatHint(kind: ReturnType<typeof columnInputKind>): string | null {
  switch (kind) {
    case "integer":
      return "Whole number";
    case "decimal":
      return "Decimal number";
    case "date":
      return "Calendar date";
    case "time":
      return "Time of day";
    case "datetime":
      return "Date and time";
    case "uuid":
      return "UUID format";
    case "json":
      return "Valid JSON";
    case "binary":
      return "Hexadecimal bytes";
    default:
      return null;
  }
}
