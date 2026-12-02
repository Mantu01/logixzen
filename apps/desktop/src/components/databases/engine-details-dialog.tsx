"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import type { EngineCatalogEntry, InstallationRecord } from "@/shared/engines";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
import { methodLabel } from "@/lib/engine-status";
import { formatDate } from "@/shared/format";

interface EngineDetailsDialogProps {
  record: InstallationRecord | null;
  entry: EngineCatalogEntry | null;
  isOpen: boolean;
  onClose: () => void;
}

function DetailRow({
  label,
  value,
  striped = false,
  uppercase = false,
  breakAll = false,
}: {
  label: string;
  value: string;
  striped?: boolean;
  uppercase?: boolean;
  breakAll?: boolean;
}): React.ReactElement {
  return (
    <div
      className={
        striped
          ? "flex justify-between gap-4 bg-surface-alt/40 p-2.5"
          : "flex justify-between gap-4 p-2.5"
      }
    >
      <span className="shrink-0 text-[10px] uppercase text-muted-dim">
        {label}
      </span>
      <span
        className={`text-right text-foreground${uppercase ? " uppercase" : ""}${breakAll ? " break-all" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}

export function EngineDetailsDialog({
  record,
  entry,
  isOpen,
  onClose,
}: EngineDetailsDialogProps): React.ReactElement {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  return (
    <Dialog
      open={isOpen && record !== null && entry !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent
        showCloseButton
        className="max-h-[90vh] max-w-lg gap-0 overflow-y-auto p-5 text-[12px]"
      >
        <div className="border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Info className="size-4 shrink-0 text-primary" />
            <DialogTitle className="text-[13.5px] font-semibold">
              {entry?.displayName} — Technical Details
            </DialogTitle>
          </div>
          <DialogDescription className="mt-1 text-[11px] text-muted">
            Installed runtime configuration, connection target, and storage paths.
          </DialogDescription>
        </div>

        {record && entry ? (
          <>
            <div className="mt-4 divide-y divide-border border border-border font-mono text-[11.5px]">
              <DetailRow label="Install Method" value={methodLabel(record.method)} striped />
              <DetailRow label="Version / Pin" value={record.installedVersion ?? entry.pin} />
              <DetailRow label="Dialect" value={entry.dialect} striped uppercase />
              <DetailRow
                label="Target / Port"
                value={record.port ? `127.0.0.1:${record.port}` : "Local runtime"}
              />
              <DetailRow
                label="Install Location"
                value={record.dataLocation ?? "App Data Directory"}
                striped
                breakAll
              />
              <DetailRow label="License" value={entry.license} />
              <DetailRow label="Installed Date" value={formatDate(record.createdAt)} striped />
              <DetailRow
                label="Last Verification"
                value={
                  record.lastVerification
                    ? formatDate(record.lastVerification.checkedAt)
                    : "Not verified"
                }
              />
            </div>

            <div className="mt-4">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="flex items-center gap-1.5 py-1 font-mono text-[11px] text-muted transition-colors hover:text-foreground"
              >
                {advancedOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>Advanced Technical Identifiers</span>
              </button>

              {advancedOpen ? (
                <div className="mt-2 flex flex-col gap-1.5 border border-border bg-surface-alt/50 p-2.5 font-mono text-[10.5px] text-muted">
                  <div>
                    <span className="text-muted-dim">Option ID:</span>{" "}
                    {record.optionId}
                  </div>
                  {record.secretRef ? (
                    <div>
                      <span className="text-muted-dim">Secret Ref:</span>{" "}
                      {record.secretRef}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
