"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Link2, X } from "lucide-react";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import type { EngineDialect } from "@/shared/engines";
import type { TableInfo } from "@/shared/desktop-api";
import { buildUpdateCellQuery } from "@/lib/studio-sql";
import { errorMessage } from "@/shared/format";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import { Checkbox } from "@logixzen/ui/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@logixzen/ui/components/ui/table";
import { Textarea } from "@logixzen/ui/components/ui/textarea";

function formatCellDraft(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
}

export function CellInspectorPane({
  table,
  row,
  column,
  value,
  dialect,
  onClose,
  onSaved,
}: {
  table: TableInfo;
  row: Record<string, unknown>;
  column: TableInfo["columns"][number];
  value: unknown;
  dialect: EngineDialect;
  onClose: () => void;
  onSaved: () => void;
}): React.ReactElement {
  const [prevTarget, setPrevTarget] = useState({
    tableName: table.name,
    columnName: column.name,
    row,
    value,
  });
  const [draft, setDraft] = useState(() => formatCellDraft(value));
  const [useNull, setUseNull] = useState(value === null || value === undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (
    prevTarget.tableName !== table.name ||
    prevTarget.columnName !== column.name ||
    prevTarget.row !== row ||
    prevTarget.value !== value
  ) {
    setPrevTarget({
      tableName: table.name,
      columnName: column.name,
      row,
      value,
    });
    setDraft(formatCellDraft(value));
    setUseNull(value === null || value === undefined);
    setError(null);
  }

  const canEdit =
    (table.primaryKey?.length ?? 0) > 0 ||
    table.columns.some((col) => col.primaryKey);

  const save = async (): Promise<void> => {
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    const sql = buildUpdateCellQuery(
      table,
      row,
      column.name,
      { useNull, raw: draft },
      dialect,
    );
    if (!sql) return;
    setSaving(true);
    setError(null);
    try {
      const res = await bridge.execute(sql);
      const err = res.find((item) => item.error !== undefined)?.error;
      if (err) {
        setError(err);
        return;
      }
      onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="Cell inspector"
      className="flex shrink-0 flex-col border-l border-border bg-surface-alt/95 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:w-[min(20rem,100%)] md:w-72 md:bg-surface-alt/70"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-mono text-[11.5px] font-semibold text-foreground">
            {column.primaryKey ? (
              <KeyRound className="size-3 shrink-0 text-primary" />
            ) : null}
            <span className="truncate">{column.name}</span>
          </div>
          <p className="font-mono text-[10px] uppercase text-muted-dim">
            {column.type || "TEXT"} {column.notNull ? "· NOT NULL" : "· NULLABLE"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close cell inspector"
          onClick={onClose}
          className="p-1 text-muted-dim hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div className="flex items-center justify-between gap-2">
          {!column.notNull ? (
            <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-muted">
              <Checkbox
                checked={useNull}
                onCheckedChange={(checked) => setUseNull(checked === true)}
              />
              NULL
            </label>
          ) : (
            <span className="font-mono text-[10px] uppercase text-muted-dim">
              Required
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(useNull ? "NULL" : draft)
                .then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1200);
                })
                .catch(() => undefined);
            }}
          >
            {copied ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        <Textarea
          value={useNull ? "" : draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (useNull) setUseNull(false);
          }}
          readOnly={!canEdit}
          placeholder={useNull ? "NULL" : "Value..."}
          className="min-h-40 resize-y bg-surface font-mono text-[11.5px]"
        />

        {!canEdit ? (
          <p className="text-[11px] text-muted-dim">
            Read-only preview: add a primary key to enable direct cell updates.
          </p>
        ) : null}

        {error ? (
          <Alert variant="destructive" className="p-2 font-mono text-[10.5px]">
            <AlertDescription className="text-[10.5px]">{error}</AlertDescription>
          </Alert>
        ) : null}
      </div>

      {canEdit ? (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-3 py-2">
          <Button
            type="button"
            size="xs"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? <Spinner className="size-3" /> : null}
            Save cell
          </Button>
        </div>
      ) : null}
    </aside>
  );
}

export function TableStructureView({
  table,
  onSelectRelatedTable,
}: {
  table: TableInfo;
  onSelectRelatedTable: (name: string) => void;
}): React.ReactElement {
  const fkMap = new Map(table.foreignKeys.map((fk) => [fk.from, fk]));
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="border border-border bg-surface">
        <Table className="font-mono text-[11.5px]">
          <TableHeader className="border-b border-border bg-surface-alt text-[10px] uppercase tracking-wider text-muted-dim">
            <TableRow className="hover:bg-surface-alt">
              <TableHead className="h-auto w-12 border-r border-border px-3 py-2 text-right">#</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2">Column</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2">Type</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2">Constraints</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2">Default</TableHead>
              <TableHead className="h-auto px-3 py-2">Foreign key</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.columns.map((col, idx) => {
              const fk = fkMap.get(col.name);
              return (
                <TableRow
                  key={col.name}
                  className="border-b border-border/70 last:border-b-0"
                >
                  <TableCell className="border-r border-border/70 px-3 py-2 text-right tabular-nums text-muted-dim">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="border-r border-border/70 px-3 py-2 font-semibold text-foreground">
                    <span className="flex items-center gap-1.5">
                      {col.primaryKey ? (
                        <KeyRound className="size-3 text-primary" />
                      ) : fk ? (
                        <Link2 className="size-3 text-muted" />
                      ) : null}
                      {col.name}
                    </span>
                  </TableCell>
                  <TableCell className="border-r border-border/70 px-3 py-2 uppercase text-muted">
                    {col.type || "TEXT"}
                  </TableCell>
                  <TableCell className="border-r border-border/70 px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {col.primaryKey ? (
                        <Badge variant="default" className="h-4 px-1 text-[9.5px]">
                          PK
                        </Badge>
                      ) : null}
                      {col.notNull ? (
                        <Badge variant="secondary" className="h-4 px-1 text-[9.5px]">
                          NOT NULL
                        </Badge>
                      ) : (
                        <span className="text-[10.5px] text-muted-dim">
                          NULLABLE
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="border-r border-border/70 px-3 py-2 text-muted">
                    {col.defaultValue === null || col.defaultValue === undefined
                      ? "—"
                      : String(col.defaultValue)}
                  </TableCell>
                  <TableCell className="px-3 py-2">
                    {fk ? (
                      <button
                        type="button"
                        onClick={() => onSelectRelatedTable(fk.table)}
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <Link2 className="size-3" />
                        {fk.table}.{fk.to}
                      </button>
                    ) : (
                      <span className="text-muted-dim">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
