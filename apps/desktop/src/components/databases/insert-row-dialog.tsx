"use client";

import { useState } from "react";
import { Plus, RefreshCw, RotateCcw, X } from "lucide-react";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import type { EngineDialect } from "@/shared/engines";
import type { ColumnInfo, TableInfo } from "@/shared/desktop-api";
import { dialectLabel } from "@/shared/dialect-sql";
import {
  buildInsertRowQuery,
  canUseDefault,
  columnInputKind,
  createInitialInsertFields,
  hasDefaultValue,
  initialFieldModeFor,
  INSERT_FORMAT_HINTS,
  insertPlaceholderFor,
  validateInsertRowFields,
  type ColumnFieldState,
  type ColumnInputKind,
  type InsertFieldMode,
} from "@/lib/studio-sql";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Badge } from "@logixzen/ui/components/ui/badge";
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
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

function ColumnModeSwitch({
  column,
  mode,
  onSelect,
}: {
  column: ColumnInfo;
  mode: InsertFieldMode;
  onSelect: (next: InsertFieldMode) => void;
}): React.ReactElement | null {
  const allowDefault = canUseDefault(column);
  const allowNull = !column.notNull;
  if (!allowDefault && !allowNull) return null;

  const options: Array<{ id: InsertFieldMode; label: string }> = [
    { id: "value", label: "Value" },
    ...(allowNull ? [{ id: "null" as const, label: "NULL" }] : []),
    ...(allowDefault ? [{ id: "default" as const, label: "Default" }] : []),
  ];

  return (
    <ToggleGroup
      type="single"
      value={mode}
      variant="outline"
      size="sm"
      onValueChange={(next) => {
        if (next) onSelect(next as InsertFieldMode);
      }}
      className="h-6 border-border bg-surface-alt"
    >
      {options.map((opt) => (
        <ToggleGroupItem
          key={opt.id}
          value={opt.id}
          className="h-6 border-0 px-2 font-mono text-[10px] uppercase tracking-wider"
        >
          {opt.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function ColumnInput({
  column,
  kind,
  field,
  invalid,
  onValueChange,
  onActivateValue,
}: {
  column: ColumnInfo;
  kind: ColumnInputKind;
  field: ColumnFieldState;
  invalid: boolean;
  onValueChange: (next: string) => void;
  onActivateValue: () => void;
}): React.ReactElement {
  const isValueMode = field.mode === "value";
  const placeholder = insertPlaceholderFor(column, kind, field.mode);

  if (kind === "boolean") {
    return (
      <div className="flex w-full items-center gap-1">
        <Select value={isValueMode ? field.raw : ""} onValueChange={onValueChange}>
          <SelectTrigger
            size="sm"
            className={cn(
              "h-8 min-w-0 flex-1 bg-surface font-mono text-[11.5px]",
              !isValueMode && "bg-surface-alt/60 text-muted-dim",
              invalid && "border-error",
            )}
          >
            <SelectValue placeholder={placeholder} />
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
      </div>
    );
  }

  if (kind === "json" || kind === "binary") {
    return (
      <Textarea
        value={isValueMode ? field.raw : ""}
        readOnly={!isValueMode}
        rows={3}
        placeholder={placeholder}
        onClick={() => {
          if (!isValueMode) onActivateValue();
        }}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          "min-h-0 w-full resize-y bg-surface font-mono text-[11.5px]",
          !isValueMode && "cursor-pointer bg-surface-alt/60 text-muted-dim",
          invalid && "border-error",
        )}
      />
    );
  }

  const inputType =
    !isValueMode
      ? "text"
      : kind === "date"
        ? "date"
        : kind === "time"
          ? "time"
          : kind === "datetime"
            ? "datetime-local"
            : kind === "integer" || kind === "decimal"
              ? "number"
              : "text";

  return (
    <div className="flex w-full items-center gap-1">
      <Input
        type={inputType}
        value={isValueMode ? field.raw : ""}
        readOnly={!isValueMode}
        step={
          isValueMode
            ? kind === "decimal"
              ? "any"
              : kind === "integer" || kind === "time" || kind === "datetime"
                ? 1
                : undefined
            : undefined
        }
        placeholder={placeholder}
        onClick={() => {
          if (!isValueMode) onActivateValue();
        }}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          "h-8 min-w-0 flex-1 bg-surface font-mono text-[11.5px]",
          !isValueMode && "cursor-pointer bg-surface-alt/60 text-muted-dim",
          invalid && "border-error",
        )}
      />
      {kind === "uuid" ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onValueChange(crypto.randomUUID())}
          className="h-8 shrink-0 px-2 font-mono text-[10px]"
          title="Generate UUID"
          aria-label={`Generate UUID for ${column.name}`}
        >
          <RefreshCw className="size-3.5" />
        </Button>
      ) : null}
    </div>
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-surface-alt px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <DialogTitle className="truncate font-mono text-[12.5px]">
                Insert row · {table.name}
              </DialogTitle>
              <Badge variant="outline" className="shrink-0 font-mono text-[9.5px] uppercase">
                {dialectLabel(dialect)}
              </Badge>
            </div>
            <DialogDescription className="mt-0.5 text-[11px] text-muted">
              Choose Value, NULL, or Default per column. Click a field to enter a custom value.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
            className="text-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </Button>
        </header>

        {open ? (
          <InsertRowForm
            key={`${table.name}:${table.columns.map((c) => `${c.name}:${c.type}`).join("|")}`}
            table={table}
            dialect={dialect}
            onClose={() => onOpenChange(false)}
            onInserted={onInserted}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function InsertRowForm({
  table,
  dialect,
  onClose,
  onInserted,
}: {
  table: TableInfo;
  dialect: EngineDialect;
  onClose: () => void;
  onInserted: () => void;
}): React.ReactElement {
  const [fields, setFields] = useState<Record<string, ColumnFieldState>>(() =>
    createInitialInsertFields(table),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidColumns, setInvalidColumns] = useState<Record<string, string>>(
    {},
  );

  const clearColumnError = (column: string): void => {
    setError(null);
    setInvalidColumns((prev) => {
      if (!(column in prev)) return prev;
      const next = { ...prev };
      delete next[column];
      return next;
    });
  };

  const resetAll = (): void => {
    setFields(createInitialInsertFields(table));
    setError(null);
    setInvalidColumns({});
  };

  const setMode = (column: string, mode: InsertFieldMode): void => {
    clearColumnError(column);
    setFields((prev) => ({
      ...prev,
      [column]: { mode, raw: prev[column]?.raw ?? "" },
    }));
  };

  const updateValue = (column: string, raw: string): void => {
    clearColumnError(column);
    setFields((prev) => ({
      ...prev,
      [column]: { mode: "value", raw },
    }));
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const bridge = window.logixzen?.database;
    if (!bridge || table.columns.length === 0) return;

    const { payload, invalidColumns: nextInvalid } = validateInsertRowFields(
      table,
      fields,
    );

    const firstInvalid = Object.entries(nextInvalid)[0];
    if (firstInvalid !== undefined) {
      setInvalidColumns(nextInvalid);
      setError(`${firstInvalid[0]}: ${firstInvalid[1]}`);
      return;
    }

    setBusy(true);
    setError(null);
    setInvalidColumns({});
    try {
      const result = await bridge.execute(
        buildInsertRowQuery(table, payload, dialect),
      );
      const failure = result.find((item) => item.error !== undefined)?.error;
      if (failure !== undefined) {
        setError(failure);
        return;
      }
      onClose();
      onInserted();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-center gap-4 border-b border-border bg-surface px-4 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-dim sm:grid">
          <span>Column</span>
          <span>Value & Mode</span>
        </div>

        {table.columns.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-muted-dim">
            Table has no columns.
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border">
            {table.columns.map((column) => {
              const field = fields[column.name] ?? {
                mode: initialFieldModeFor(column),
                raw: "",
              };
              const kind = columnInputKind(column.type);
              const fieldError = invalidColumns[column.name] ?? null;
              const hint =
                field.mode === "value" ? INSERT_FORMAT_HINTS[kind] ?? null : null;

              return (
                <div
                  key={column.name}
                  className="grid grid-cols-1 items-start gap-2.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:gap-4"
                >
                  <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-mono text-[12px] font-semibold text-foreground">
                        {column.name}
                      </span>
                      {column.primaryKey ? (
                        <Badge variant="default" className="h-4 px-1 font-mono text-[9px] uppercase">
                          PK
                        </Badge>
                      ) : null}
                      {column.autoIncrement ? (
                        <Badge variant="secondary" className="h-4 px-1 font-mono text-[9px] uppercase">
                          Auto
                        </Badge>
                      ) : null}
                      {column.notNull ? (
                        <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] uppercase">
                          Not null
                        </Badge>
                      ) : null}
                    </div>
                    <span className="truncate font-mono text-[10px] uppercase text-muted-dim">
                      {column.type || "TEXT"}
                      {hasDefaultValue(column)
                        ? ` · default ${String(column.defaultValue)}`
                        : ""}
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <ColumnModeSwitch
                        column={column}
                        mode={field.mode}
                        onSelect={(mode) => setMode(column.name, mode)}
                      />
                      {hint ? (
                        <span className="font-mono text-[10px] text-muted-dim">
                          {hint}
                        </span>
                      ) : null}
                    </div>
                    <ColumnInput
                      column={column}
                      kind={kind}
                      field={field}
                      invalid={fieldError !== null}
                      onValueChange={(next) => updateValue(column.name, next)}
                      onActivateValue={() => setMode(column.name, "value")}
                    />
                    {fieldError !== null ? (
                      <span className="font-mono text-[10px] text-error">
                        {fieldError}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error !== null ? (
        <Alert
          variant="destructive"
          className="shrink-0 border-x-0 border-b-0 px-4 py-2 font-mono text-[11px]"
        >
          <AlertDescription className="text-[11px]">{error}</AlertDescription>
        </Alert>
      ) : null}

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-alt/40 px-4 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={resetAll}
          className="text-muted-dim hover:text-foreground"
        >
          <RotateCcw data-icon="inline-start" />
          Reset
        </Button>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={busy || table.columns.length === 0}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Plus data-icon="inline-start" />
            )}
            Insert row
          </Button>
        </div>
      </footer>
    </form>
  );
}
