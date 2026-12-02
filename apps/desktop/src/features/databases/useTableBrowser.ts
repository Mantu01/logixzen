"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TableInfo } from "@/shared/desktop-api";
import type { EngineDialect } from "@/shared/engines";
import {
  buildBrowseQuery,
  buildCountQuery,
  buildDeleteRowsQuery,
} from "@/lib/studio-sql";
import type {
  StudioCellSelection,
  StudioGridColumn,
  StudioGridSort,
} from "@logixzen/ui/components/studio-data-grid";
import { errorMessage } from "@logixzen/ui/lib/utils";

export function useTableBrowser({
  resolvedTable,
  engineInstalled,
  activeDatasetId,
  activeDialect,
}: {
  resolvedTable: TableInfo | null;
  engineInstalled: boolean;
  activeDatasetId: string | null;
  activeDialect: EngineDialect;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<StudioGridSort | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filterColumn, setFilterColumn] = useState("__all__");

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [selectedCell, setSelectedCell] = useState<StudioCellSelection | null>(
    null,
  );
  const [refreshTick, setRefreshTick] = useState(0);

  const resetTableControls = useCallback((): void => {
    setPage(1);
    setSort(null);
    setSearchInput("");
    setAppliedSearch("");
    setFilterColumn("__all__");
    setSelectedRows(new Set());
    setSelectedCell(null);
    setGridError(null);
  }, []);

  const reloadTableData = useCallback((): void => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const bridge = window.logixzen?.database;
    if (!bridge || !engineInstalled || !resolvedTable || activeDatasetId === null) {
      Promise.resolve().then(() => {
        if (!active) return;
        setRows([]);
        setTotalRows(0);
        setGridLoading(false);
      });
      return () => {
        active = false;
      };
    }

    const offset = (page - 1) * pageSize;
    const countSql = buildCountQuery(
      resolvedTable,
      activeDialect,
      appliedSearch,
      filterColumn,
    );
    const dataSql = buildBrowseQuery({
      table: resolvedTable,
      dialect: activeDialect,
      limit: pageSize,
      offset,
      sort,
      searchTerm: appliedSearch,
      filterColumn,
    });

    Promise.resolve()
      .then(async () => {
        if (!active) return;
        setGridLoading(true);
        setGridError(null);
        const results = await bridge.execute(`${countSql}\n${dataSql}`);
        if (!active) return;
        const countRes = results[0];
        const dataRes = results[1];
        const countErr = countRes?.error;
        if (countErr) {
          setGridError(countErr);
          setRows([]);
          setTotalRows(0);
          return;
        }
        const firstRow = countRes?.rows[0];
        const nextTotal =
          firstRow !== undefined
            ? Number(
                firstRow.total ??
                  firstRow.TOTAL ??
                  Object.values(firstRow)[0] ??
                  0,
              )
            : 0;

        const dataErr = dataRes?.error;
        if (dataErr) {
          setGridError(dataErr);
          setRows([]);
          setTotalRows(Number.isFinite(nextTotal) ? nextTotal : 0);
          return;
        }

        setTotalRows(Number.isFinite(nextTotal) ? nextTotal : 0);
        setRows(dataRes?.rows ?? []);
        setSelectedRows(new Set());
        setSelectedCell(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setGridError(errorMessage(caught));
        setRows([]);
      })
      .finally(() => {
        if (active) setGridLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    engineInstalled,
    activeDatasetId,
    resolvedTable,
    activeDialect,
    page,
    pageSize,
    sort,
    appliedSearch,
    filterColumn,
    refreshTick,
  ]);

  const handleToggleSort = useCallback((column: string): void => {
    setPage(1);
    setSort((prev) => {
      if (prev === null || prev.column !== column) {
        return { column, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { column, direction: "desc" };
      }
      return null;
    });
  }, []);

  const handleToggleRow = useCallback((rowIndex: number): void => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  }, []);

  const handleToggleAllRows = useCallback((): void => {
    setSelectedRows((prev) => {
      if (rows.length > 0 && rows.every((_, index) => prev.has(index))) {
        return new Set();
      }
      return new Set(rows.map((_, index) => index));
    });
  }, [rows]);

  const handleDeleteSelectedRows = useCallback(async (): Promise<void> => {
    if (!resolvedTable || selectedRows.size === 0) return;
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    const pickedRows = rows.filter((_, index) => selectedRows.has(index));
    const deleteSql = buildDeleteRowsQuery(
      resolvedTable,
      pickedRows,
      activeDialect,
    );
    if (!deleteSql) return;
    setGridError(null);
    const res = await bridge.execute(deleteSql);
    const failed = res.find((item) => item.error !== undefined)?.error;
    if (failed) {
      setGridError(failed);
      return;
    }
    reloadTableData();
  }, [resolvedTable, selectedRows, rows, activeDialect, reloadTableData]);

  const gridColumns = useMemo<StudioGridColumn[]>(() => {
    if (!resolvedTable) return [];
    const fkMap = new Map(
      resolvedTable.foreignKeys.map((fk) => [
        fk.from,
        { table: fk.table, to: fk.to },
      ]),
    );
    return resolvedTable.columns.map((col) => ({
      name: col.name,
      type: col.type,
      primaryKey: col.primaryKey,
      notNull: col.notNull,
      foreignKey: fkMap.get(col.name) ?? null,
    }));
  }, [resolvedTable]);

  const activeCellRow =
    selectedCell !== null ? (rows[selectedCell.rowIndex] ?? null) : null;
  const activeCellColMeta =
    selectedCell !== null && resolvedTable
      ? (resolvedTable.columns.find((col) => col.name === selectedCell.column) ??
        null)
      : null;

  return {
    page,
    setPage,
    pageSize,
    setPageSize,
    sort,
    searchInput,
    setSearchInput,
    appliedSearch,
    setAppliedSearch,
    filterColumn,
    setFilterColumn,
    rows,
    totalRows,
    gridLoading,
    gridError,
    setGridError,
    selectedRows,
    selectedCell,
    setSelectedCell,
    resetTableControls,
    reloadTableData,
    handleToggleSort,
    handleToggleRow,
    handleToggleAllRows,
    handleDeleteSelectedRows,
    gridColumns,
    activeCellRow,
    activeCellColMeta,
  };
}
