"use client";

import { useEffect, useMemo, useState } from "react";
import type { SqlRow, TableInfo } from "@/shared/desktop-api";
import type { EngineDialect } from "@/shared/engines";
import { quoteIdent } from "@/lib/studio-sql";

export function useTableSampleRows({
  tables,
  targetTable,
  cachePrefix,
  dialect,
  enabled,
  isolatedSetupSql,
}: {
  tables: TableInfo[];
  targetTable: string | null;
  cachePrefix: string | null;
  dialect: EngineDialect;
  enabled: boolean;
  isolatedSetupSql?: string | null;
}): TableInfo[] {
  const [samplesByKey, setSamplesByKey] = useState<Record<string, SqlRow[]>>({});
  const cacheKey =
    enabled && cachePrefix && targetTable ? `${cachePrefix}:${targetTable}` : null;

  useEffect(() => {
    if (!cacheKey || !targetTable) return;
    const current = tables.find((t) => t.name === targetTable);
    if (!current || current.sampleRows.length > 0 || cacheKey in samplesByKey) {
      return;
    }
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    let cancelled = false;
    const ident = quoteIdent(targetTable, dialect);
    const sampleSql =
      dialect === "tsql" ? `SELECT TOP 5 * FROM ${ident};` : `SELECT * FROM ${ident} LIMIT 5;`;
    const promise = isolatedSetupSql
      ? bridge.isolatedRun(isolatedSetupSql, sampleSql)
      : bridge.execute(sampleSql);
    void promise
      .then((res) => {
        if (cancelled) return;
        const rows = res.at(-1)?.rows ?? [];
        setSamplesByKey((prev) =>
          cacheKey in prev ? prev : { ...prev, [cacheKey]: rows },
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cacheKey, targetTable, tables, dialect, isolatedSetupSql, samplesByKey]);

  return useMemo(() => {
    if (!cacheKey || !targetTable) return tables;
    const cached = samplesByKey[cacheKey];
    if (!cached) return tables;
    return tables.map((table) =>
      table.name === targetTable && table.sampleRows.length === 0
        ? { ...table, sampleRows: cached }
        : table,
    );
  }, [tables, cacheKey, targetTable, samplesByKey]);
}
