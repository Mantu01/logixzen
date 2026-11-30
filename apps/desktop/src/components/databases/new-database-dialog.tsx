"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import type { Dataset } from "@logixzen/shared/content";
import { prepareDatabaseScript } from "@/shared/sql";
import { slugify } from "@/lib/dataset-from-sql";
import { useSqlStore } from "@/sql/useSqlStore";
import { cn } from "@logixzen/ui/lib/utils";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@logixzen/ui/components/ui/dialog";
import dynamic from "next/dynamic";

const SqlCodeEditor = dynamic(
  () =>
    import("@/components/editor/SqlCodeEditor").then((m) => m.SqlCodeEditor),
  { ssr: false },
);

const EMPTY_TABLES: Record<string, string[]> = {};

export function NewDatabaseDialog({
  disabled = false,
  buttonSize = "sm",
  buttonLabel = "New database",
  onCreate,
}: {
  disabled?: boolean;
  buttonSize?: "xs" | "sm";
  buttonLabel?: string;
  onCreate: (dataset: Dataset) => Promise<void>;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [sql, setSql] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialect = useSqlStore((state) => state.activeDialect);
  const activeOptionId = useSqlStore((state) => state.activeOptionId);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);

  const prepared = useMemo(
    () => prepareDatabaseScript(sql, dialect),
    [sql, dialect],
  );
  const derivedName = prepared?.target.name ?? null;

  const create = async (): Promise<void> => {
    const bridge = window.logixzen?.database;
    if (bridge === undefined) {
      setError("Desktop bridge unavailable. Run the Electron app.");
      return;
    }
    if (prepared === null) {
      setError("Start the script with CREATE DATABASE <name>.");
      return;
    }
    setBusy(true);
    setError(null);
    const previousActive = await bridge.active();
    const existingList = await bridge.list();
    const targetKey = prepared.target.name.toLowerCase();
    const existedBefore = existingList.some(
      (item) => item.toLowerCase() === targetKey,
    );

    const rollback = async (): Promise<void> => {
      if (!existedBefore) {
        const quoted =
          dialect === "postgres"
            ? `"${prepared.target.name.replace(/"/g, '""')}"`
            : dialect === "mysql"
              ? `\`${prepared.target.name.replace(/`/g, "``")}\``
              : dialect === "tsql"
                ? `[${prepared.target.name.replace(/\]/g, "]]")}]`
                : prepared.target.name;
        const dropSql =
          dialect === "postgres"
            ? `DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`
            : `DROP DATABASE IF EXISTS ${quoted}`;
        try {
          await bridge.execute(dropSql);
        } catch {}
      }
      if (previousActive && previousActive.toLowerCase() !== targetKey) {
        try {
          await bridge.use(previousActive);
        } catch {}
      }
    };

    try {
      const createRes = await bridge.execute(prepared.createStatement);
      const createErr = createRes.find((item) => item.error !== undefined)?.error;
      if (createErr) {
        setError(createErr);
        return;
      }

      await bridge.use(prepared.target.name);

      if (prepared.executionSql.length > 0) {
        const execRes = await bridge.execute(prepared.executionSql);
        const execErr = execRes.find((item) => item.error !== undefined)?.error;
        if (execErr) {
          await rollback();
          setError(execErr);
          return;
        }
      }

      const activeNow = (await bridge.active()) ?? prepared.target.name;
      const dataset: Dataset = {
        id: `${activeOptionId}-${slugify(activeNow)}`,
        name: activeNow,
        description: `Created on ${activeEngineName}.`,
        setupSql: prepared.setupSql,
        tables: [],
        engineId: activeOptionId,
        dialect,
      };
      await onCreate(dataset);
      setOpen(false);
      setSql("");
    } catch (caught) {
      await rollback();
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size={buttonSize} disabled={disabled}>
          <Plus data-icon="inline-start" /> {buttonLabel}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[86vh] max-w-2xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <div className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="text-[13px]">
            New database ({activeEngineName})
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-[11px]">
            {dialect === "postgres"
              ? `Start with CREATE DATABASE <name>, optionally \\c <name>, then PostgreSQL DDL. Isolated to ${activeEngineName}.`
              : dialect === "tsql"
                ? `Start with CREATE DATABASE <name>, separate batches with GO, then T-SQL DDL. Isolated to ${activeEngineName}.`
                : `Start with CREATE DATABASE, optionally USE <name>, then your schema statements. Isolated to ${activeEngineName}.`}
          </DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="flex items-center justify-between gap-3 pb-2 text-[11px]">
            <span className="text-muted-dim">
              {dialect === "postgres" ? (
                <>
                  Connect with{" "}
                  <code className="font-mono">\c {derivedName ?? "<name>"}</code>
                </>
              ) : (
                <>
                  Switch with{" "}
                  <code className="font-mono">USE {derivedName ?? "<name>"}</code>
                </>
              )}
            </span>
            <span
              className={cn(
                "font-mono",
                derivedName === null ? "text-muted-dim" : "text-success",
              )}
            >
              {derivedName === null
                ? "no CREATE DATABASE yet"
                : `database: ${derivedName}`}
            </span>
          </div>
          <div className="min-h-0">
            <SqlCodeEditor
              value={sql}
              onChange={setSql}
              dialect={dialect}
              fontSize={12}
              tables={EMPTY_TABLES}
              placeholder={
                dialect === "tsql"
                  ? "CREATE DATABASE crm;\nGO\nUSE crm;\nCREATE TABLE customers (id INT IDENTITY(1,1) PRIMARY KEY, name NVARCHAR(100) NOT NULL);"
                  : dialect === "postgres"
                    ? "CREATE DATABASE crm;\n\\c crm\nCREATE TABLE customers (id SERIAL PRIMARY KEY, name TEXT NOT NULL);"
                    : dialect === "mysql"
                      ? "CREATE DATABASE crm;\nUSE crm;\nCREATE TABLE customers (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255) NOT NULL);"
                      : "CREATE DATABASE crm;\nUSE crm;\nCREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL);"
              }
              minHeight="260px"
            />
          </div>
          {error ? (
            <p className="mt-3 border border-error/40 bg-error/5 px-2.5 py-1.5 font-mono text-[11px] text-error">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-2.5">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={busy || derivedName === null}
            onClick={() => void create()}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}
            Create database
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
