"use client";

import { useState } from "react";
import { Code2, Download, Plus, Table2, Trash2 } from "lucide-react";
import { exportToCsv } from "@logixzen/shared/utils";
import type { TableInfo } from "@/shared/desktop-api";
import { saveTextFile } from "@/lib/save-file";
import { errorMessage } from "@logixzen/ui/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";

export type StudioView = "data" | "structure";

export function TableWorkspaceToolbar({
  table,
  totalRows,
  view,
  onViewChange,
  selectedCount,
  rows,
  onDeleteSelected,
  onInsertOpen,
  onOpenInEditor,
}: {
  table: TableInfo;
  totalRows: number;
  view: StudioView;
  onViewChange: (view: StudioView) => void;
  selectedCount: number;
  rows: Array<Record<string, unknown>>;
  onDeleteSelected: () => Promise<void>;
  onInsertOpen: () => void;
  onOpenInEditor: () => void;
}): React.ReactElement {
  const [exportError, setExportError] = useState<string | null>(null);

  const exportTable = (ext: "csv" | "json", content: string): void => {
    setExportError(null);
    void saveTextFile(
      `${table.name}.${ext}`,
      content,
      [{ name: ext.toUpperCase(), extensions: [ext] }],
    ).catch((err) => setExportError(errorMessage(err)));
  };

  return (
    <div className="flex flex-col border-b border-border bg-surface-alt">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[12.5px] font-semibold text-foreground">
          <Table2 className="size-3.5 text-primary" />
          <span>{table.name}</span>
        </div>
        <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
          {totalRows.toLocaleString()} {totalRows === 1 ? "row" : "rows"}
        </Badge>
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(value) => {
            if (value === "data" || value === "structure") {
              onViewChange(value);
            }
          }}
        >
          <ToggleGroupItem value="data" className="h-6 px-2.5 text-[11px]">
            Data
          </ToggleGroupItem>
          <ToggleGroupItem value="structure" className="h-6 px-2.5 text-[11px]">
            Structure ({table.columns.length})
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {view === "data" ? (
          <>
            {selectedCount > 0 ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="xs">
                    <Trash2 data-icon="inline-start" />
                    Delete ({selectedCount})
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      Delete {selectedCount}{" "}
                      {selectedCount === 1 ? "row" : "rows"}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Deletes the selected records from {table.name}. This cannot
                      be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={() => void onDeleteSelected()}
                    >
                      Delete rows
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onInsertOpen}
            >
              <Plus data-icon="inline-start" />
              Insert row
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={rows.length === 0}
              onClick={() => {
                const colNames = table.columns.map((c) => c.name);
                exportTable("csv", exportToCsv({ columns: colNames, rows }));
              }}
            >
              <Download data-icon="inline-start" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={rows.length === 0}
              onClick={() => exportTable("json", JSON.stringify(rows, null, 2))}
            >
              <Download data-icon="inline-start" />
              JSON
            </Button>
          </>
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onOpenInEditor}
            >
              <Code2 data-icon="inline-start" />
              Query
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Open a SELECT query for {table.name} in the SQL Editor
          </TooltipContent>
        </Tooltip>
      </div>
      </div>
      {exportError ? (
        <div className="border-t border-destructive/30 bg-destructive/10 px-3 py-1 font-mono text-[11px] text-destructive">
          {exportError}
        </div>
      ) : null}
    </div>
  );
}
