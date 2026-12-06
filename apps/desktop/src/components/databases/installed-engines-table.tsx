"use client";

import {
  ArrowRightLeft,
  HardDrive,
  Info,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  EngineCatalogEntry,
  EngineOptionId,
  EngineStorageUsage,
  InstallationRecord,
} from "@/shared/engines";
import { Button } from "@logixzen/ui/components/ui/button";
import { Panel } from "@logixzen/ui/components/panel";
import { StatusChip } from "@logixzen/ui/components/ui/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@logixzen/ui/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { formatBytes } from "@/shared/format";
import { engineTarget, methodLabel, statusLabel, statusTone } from "@/lib/engine-status";
import { cn } from "@logixzen/ui/lib/utils";

interface InstalledEnginesTableProps {
  records: InstallationRecord[];
  catalog: EngineCatalogEntry[];
  activeOptionId: EngineOptionId | null;
  storageUsage: Record<string, EngineStorageUsage>;
  isStorageLoading?: boolean;
  onRefreshStorage: () => Promise<void>;
  onSwitch: (optionId: EngineOptionId) => Promise<void>;
  onVerify: (optionId: EngineOptionId) => Promise<void>;
  onOpenUninstallConfirm: (record: InstallationRecord) => void;
  onOpenDeleteDataConfirm: (record: InstallationRecord) => void;
  onOpenDetails: (record: InstallationRecord) => void;
  isActionExecuting?: boolean;
}

function EngineRowActions({
  record,
  displayName,
  isActive,
  isBundled,
  isActionExecuting,
  onSwitch,
  onVerify,
  onOpenDetails,
  onOpenUninstallConfirm,
  onOpenDeleteDataConfirm,
}: {
  record: InstallationRecord;
  displayName: string;
  isActive: boolean;
  isBundled: boolean;
  isActionExecuting: boolean;
  onSwitch: (optionId: EngineOptionId) => Promise<void>;
  onVerify: (optionId: EngineOptionId) => Promise<void>;
  onOpenDetails: (record: InstallationRecord) => void;
  onOpenUninstallConfirm: (record: InstallationRecord) => void;
  onOpenDeleteDataConfirm: (record: InstallationRecord) => void;
}): React.ReactElement {
  const canSwitch =
    !isActive && (record.status === "ready" || record.status === "stopped");

  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {canSwitch ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void onSwitch(record.optionId)}
          disabled={isActionExecuting}
          className="h-6 border-border px-1.5 text-[10.5px]"
        >
          <ArrowRightLeft data-icon="inline-start" />
          Switch
        </Button>
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void onVerify(record.optionId)}
        disabled={isActionExecuting}
        className="h-6 border-border px-1.5 text-[10.5px]"
      >
        <RefreshCw data-icon="inline-start" />
        Verify
      </Button>

      <div className="ml-0.5 flex items-center border-l border-border pl-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => onOpenDetails(record)}
              className="text-muted hover:text-foreground"
              aria-label={`Details for ${displayName}`}
            >
              <Info />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Technical details & paths</TooltipContent>
        </Tooltip>
        {!isBundled ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => onOpenUninstallConfirm(record)}
                disabled={isActionExecuting}
                className="text-muted-dim hover:text-foreground"
                aria-label={`Uninstall ${displayName}`}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Uninstall engine</TooltipContent>
          </Tooltip>
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => onOpenDeleteDataConfirm(record)}
              disabled={isActionExecuting}
              className="text-destructive/75 hover:text-destructive"
              aria-label={`Delete data for ${displayName}`}
            >
              <ShieldAlert />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Delete all stored database files</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

export function InstalledEnginesTable({
  records,
  catalog,
  activeOptionId,
  storageUsage,
  isStorageLoading = false,
  onRefreshStorage,
  onSwitch,
  onVerify,
  onOpenUninstallConfirm,
  onOpenDeleteDataConfirm,
  onOpenDetails,
  isActionExecuting = false,
}: InstalledEnginesTableProps): React.ReactElement {
  const rows = records.map((record) => {
    const entry = catalog.find((item) => item.id === record.optionId);
    return {
      record,
      entry,
      displayName: entry?.displayName ?? record.optionId,
      isActive: record.optionId === activeOptionId,
      isBundled: entry?.bundled === true || record.method === "bundled",
      storage: storageUsage[record.optionId],
      targetText: engineTarget(record),
    };
  });

  return (
    <Panel
      title="Installed engines"
      description="Operational state, storage footprint and maintenance actions."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void onRefreshStorage()}
          disabled={isStorageLoading}
          className="h-7 border-border px-2 text-[11px]"
        >
          <HardDrive
            data-icon="inline-start"
            className={cn(isStorageLoading && "animate-pulse")}
          />
          Recalculate storage
        </Button>
      }
    >
      <div className="divide-y divide-border md:hidden">
        {rows.map(({ record, entry, displayName, isActive, isBundled, storage, targetText }) => (
            <div
              key={record.optionId}
              className={cn(
                "flex flex-col gap-2.5 p-3",
                isActive && "bg-primary/[0.03]",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-semibold text-foreground">
                      {displayName}
                    </span>
                    {isBundled ? <StatusChip tone="success">Bundled</StatusChip> : null}
                    {isActive ? <StatusChip tone="info">Active</StatusChip> : null}
                  </div>
                  <div className="font-mono text-[10px] text-muted-dim">
                    {record.optionId} · {methodLabel(record.method)} v
                    {record.installedVersion ?? entry?.pin ?? "—"}
                  </div>
                </div>
                <StatusChip tone={statusTone(record.status)}>
                  {statusLabel(record.status)}
                </StatusChip>
              </div>

              <div className="grid grid-cols-1 gap-1.5 border border-border bg-surface-alt/50 p-2 font-mono text-[10.5px] sm:grid-cols-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] uppercase text-muted-dim">
                    Target:{" "}
                  </span>
                  <span className="break-all text-foreground">{targetText}</span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase text-muted-dim">
                    Storage:{" "}
                  </span>
                  <span className="numeric text-foreground">
                    DB{" "}
                    {storage?.practiceBytes !== undefined
                      ? formatBytes(storage.practiceBytes)
                      : "—"}{" "}
                     · Total{" "}
                    {storage?.dataBytes !== undefined
                      ? formatBytes(storage.dataBytes)
                      : "—"}
                  </span>
                </div>
              </div>

              <EngineRowActions
                record={record}
                displayName={displayName}
                isActive={isActive}
                isBundled={isBundled}
                isActionExecuting={isActionExecuting}
                onSwitch={onSwitch}
                onVerify={onVerify}
                onOpenDetails={onOpenDetails}
                onOpenUninstallConfirm={onOpenUninstallConfirm}
                onOpenDeleteDataConfirm={onOpenDeleteDataConfirm}
              />
            </div>
        ))}
      </div>

      <div className="hidden w-full overflow-x-auto md:block">
        <Table className="text-[11.5px]">
          <TableHeader>
            <TableRow className="border-b border-border bg-surface-alt font-mono text-[9.5px] uppercase tracking-wider text-muted hover:bg-surface-alt">
              <TableHead className="h-auto border-r border-border px-3 py-2 font-semibold">Engine</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2 font-semibold">Runtime</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2 font-semibold">Target</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2 font-semibold">Status</TableHead>
              <TableHead className="h-auto border-r border-border px-3 py-2 font-semibold">Storage</TableHead>
              <TableHead className="h-auto px-3 py-2 text-right font-semibold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ record, entry, displayName, isActive, isBundled, storage, targetText }) => (
              <TableRow
                key={record.optionId}
                className={cn(
                  "border-b border-border last:border-b-0 odd:bg-surface even:bg-surface-alt/35 hover:bg-surface-hover/60",
                  isActive && "bg-primary/[0.04]",
                )}
              >
                <TableCell className="border-r border-border px-3 py-2.5 align-middle">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">
                      {displayName}
                    </span>
                    {isBundled ? (
                      <StatusChip tone="success">Bundled</StatusChip>
                    ) : null}
                    {isActive ? (
                      <StatusChip tone="info">Active</StatusChip>
                    ) : null}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-dim">
                    {record.optionId}
                  </div>
                </TableCell>

                <TableCell className="whitespace-nowrap border-r border-border px-3 py-2.5 align-middle">
                  <div className="text-foreground/90">
                    {methodLabel(record.method)}
                  </div>
                  <div className="numeric mt-0.5 font-mono text-[10px] text-muted-dim">
                    v{record.installedVersion ?? entry?.pin ?? "—"}
                  </div>
                </TableCell>

                <TableCell className="max-w-[180px] border-r border-border px-3 py-2.5 align-middle font-mono text-[11px] text-muted-dim">
                  {targetText !== "—" ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="block truncate">{targetText}</span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-md break-all font-mono text-[11px]">
                        {record.port !== undefined && record.dataLocation
                          ? `127.0.0.1:${record.port} · ${record.dataLocation}`
                          : targetText}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    "—"
                  )}
                </TableCell>

                <TableCell className="whitespace-nowrap border-r border-border px-3 py-2.5 align-middle">
                  <StatusChip tone={statusTone(record.status)}>
                    {statusLabel(record.status)}
                  </StatusChip>
                </TableCell>

                <TableCell className="numeric whitespace-nowrap border-r border-border px-3 py-2.5 align-middle font-mono">
                  <div className="flex items-baseline gap-1.5 text-[11px] text-foreground">
                    <span className="text-[9.5px] uppercase text-muted-dim">
                      DB
                    </span>
                    <span>
                      {storage?.practiceBytes !== undefined
                        ? formatBytes(storage.practiceBytes)
                        : "—"}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 text-[10px] text-muted-dim">
                    <span className="text-[9px] uppercase">Total</span>
                    <span>
                      {storage?.dataBytes !== undefined
                        ? formatBytes(storage.dataBytes)
                        : "—"}
                    </span>
                  </div>
                </TableCell>

                <TableCell className="whitespace-nowrap px-3 py-2.5 align-middle">
                  <EngineRowActions
                    record={record}
                    displayName={displayName}
                    isActive={isActive}
                    isBundled={isBundled}
                    isActionExecuting={isActionExecuting}
                    onSwitch={onSwitch}
                    onVerify={onVerify}
                    onOpenDetails={onOpenDetails}
                    onOpenUninstallConfirm={onOpenUninstallConfirm}
                    onOpenDeleteDataConfirm={onOpenDeleteDataConfirm}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
