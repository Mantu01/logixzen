"use client";

import { Check, Database, ExternalLink, HardDrive } from "lucide-react";
import { StatusChip } from "@logixzen/ui/components/ui/status-chip";
import { platformOf } from "@/shared/engine-catalog";
import { formatBytes } from "@/shared/format";
import {
  methodLabel as formatMethodLabel,
  statusLabel as sharedStatusLabel,
  statusTone,
} from "@/lib/engine-status";
import type {
  EngineCatalogEntry,
  EngineOffer,
  InstallationRecord,
  PlatformSnapshot,
  RequirementKind,
} from "@/shared/engines";
import { cn } from "@logixzen/ui/lib/utils";

export type Step = "select" | "review" | "install" | "done";

const STEPS: Array<{ id: Step; label: string }> = [
  { id: "select", label: "Select" },
  { id: "review", label: "Review" },
  { id: "install", label: "Install" },
  { id: "done", label: "Ready" },
];

export const LICENSE_IDS = new Set<string>(["mysql", "sqlserver"]);

export const REQUIREMENT_LABELS: Record<RequirementKind, string> = {
  platform: "Operating system",
  "os-version": "Windows version",
  memory: "Memory",
  disk: "Free disk space",
};

export function downloadBytesFor(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot | null,
): number {
  const platform = snapshot === null ? null : platformOf(snapshot);
  if (platform !== null && entry.sizes[platform] !== undefined) {
    return entry.sizes[platform]?.downloadBytes ?? 0;
  }
  return Object.values(entry.sizes)[0]?.downloadBytes ?? 0;
}

export function installedBytesFor(
  entry: EngineCatalogEntry,
  snapshot: PlatformSnapshot | null,
): number {
  const platform = snapshot === null ? null : platformOf(snapshot);
  const size =
    (platform !== null ? entry.sizes[platform] : undefined) ??
    Object.values(entry.sizes)[0];
  return size?.installedBytes ?? entry.minDiskBytes ?? 0;
}

export function methodLabel(entry: EngineCatalogEntry): string {
  return formatMethodLabel(entry.method);
}

export function statusLabel(record: InstallationRecord | undefined): {
  label: string;
  tone: "success" | "warning" | "info" | "neutral";
} {
  if (record === undefined) return { label: "Not installed", tone: "neutral" };
  if (record.status === "ready") return { label: "Installed", tone: "success" };
  return {
    label: sharedStatusLabel(record.status),
    tone: statusTone(record.status),
  };
}

export function StepBar({ step }: { step: Step }): React.ReactElement {
  const current = STEPS.findIndex((entry) => entry.id === step);
  return (
    <ol className="flex items-center gap-1.5">
      {STEPS.map((entry, index) => (
        <li key={entry.id} className="flex items-center gap-1.5">
          <span
            className={cn(
              "flex items-center gap-1.5 border px-1.5 py-0.5 text-[10px] uppercase tracking-wider",
              index === current
                ? "border-primary/40 bg-primary/10 text-primary"
                : index < current
                  ? "border-success/35 bg-success/10 text-success"
                  : "border-border text-muted-dim",
            )}
          >
            <span className="font-mono">{index + 1}</span>
            {entry.label}
          </span>
          {index < STEPS.length - 1 ? (
            <span className="text-[10px] text-muted-dim">/</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function ReviewRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}): React.ReactElement {
  return (
    <div className="flex items-start justify-between gap-4 px-3 py-2">
      <dt className="text-muted-dim">{label}</dt>
      <dd
        className={cn(
          "max-w-[70%] break-words text-right text-foreground",
          mono && "font-mono text-[10.5px]",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export function EngineDetails({
  offer,
  record,
  snapshot,
}: {
  offer: EngineOffer | null;
  record: InstallationRecord | undefined;
  snapshot: PlatformSnapshot | null;
}): React.ReactElement {
  if (offer === null) {
    return (
      <aside className="border border-border bg-surface p-3 text-[11.5px] text-muted-dim">
        Select an engine to see its requirements, license and install source.
      </aside>
    );
  }

  const { entry } = offer;
  const download = downloadBytesFor(entry, snapshot);
  const status = statusLabel(record);
  const capabilities = [
    entry.capabilities.backup && "Backup",
    entry.capabilities.portConfig && "Port config",
    entry.capabilities.introspection && "Schema introspection",
    entry.capabilities.multipleInstances && "Multiple databases",
  ].filter(Boolean) as string[];

  return (
    <aside className="flex flex-col gap-3 border border-border bg-surface p-3 text-[11.5px]">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="size-4 shrink-0 text-primary" />
            <div>
              <h2 className="font-semibold text-foreground">
                {entry.displayName}
              </h2>
              <p className="font-mono text-[10px] text-muted-dim">
                {entry.advancedName}
              </p>
            </div>
          </div>
          <StatusChip tone={status.tone}>{status.label}</StatusChip>
        </div>
        <p className="mt-1.5 leading-relaxed text-muted">{entry.purpose}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-border py-2.5 font-mono text-[10.5px]">
        <div>
          <dt className="text-muted-dim">Version</dt>
          <dd className="text-foreground">{entry.pin}</dd>
        </div>
        <div>
          <dt className="text-muted-dim">Publisher</dt>
          <dd className="truncate text-foreground">{entry.publisher}</dd>
        </div>
        <div>
          <dt className="text-muted-dim">Method</dt>
          <dd className="text-foreground">{methodLabel(entry)}</dd>
        </div>
        <div>
          <dt className="text-muted-dim">Dialect</dt>
          <dd className="uppercase text-foreground">{entry.dialect}</dd>
        </div>
        <div>
          <dt className="text-muted-dim">Download</dt>
          <dd className="text-foreground">
            {download > 0 ? formatBytes(download) : "Remote pack"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-dim">Min disk / RAM</dt>
          <dd className="text-foreground">
            {formatBytes(entry.minDiskBytes ?? 0)} /{" "}
            {entry.minMemoryBytes ? formatBytes(entry.minMemoryBytes) : "Minimal"}
          </dd>
        </div>
      </dl>

      <div>
        <span className="section-label">Supported platforms</span>
        <div className="mt-1 flex flex-wrap gap-1">
          {entry.platforms.map((platform) => (
            <span
              key={platform}
              className="border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[9.5px] text-muted"
            >
              {platform}
            </span>
          ))}
        </div>
      </div>

      <div>
        <span className="section-label">Capabilities</span>
        <div className="mt-1 flex flex-wrap gap-1">
          {capabilities.map((cap) => (
            <span
              key={cap}
              className="border border-border bg-surface-alt px-1.5 py-0.5 text-[10px] text-foreground"
            >
              {cap}
            </span>
          ))}
        </div>
      </div>

      <div>
        <span className="section-label">Requirements</span>
        <ul className="mt-1.5 flex flex-col gap-1">
          {offer.checks.length === 0 ? (
            <li className="flex items-center gap-1.5 text-success">
              <Check className="size-3" />
              No extra requirements
            </li>
          ) : (
            offer.checks.map((check) => (
              <li
                key={check.kind}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-muted">
                  {REQUIREMENT_LABELS[check.kind]}
                </span>
                <span
                  className={cn(
                    "font-mono text-[10px]",
                    check.status === "met"
                      ? "text-success"
                      : check.status === "warn"
                        ? "text-warning"
                        : check.status === "unknown"
                          ? "text-muted-dim"
                          : "text-destructive",
                  )}
                >
                  {check.status}
                </span>
              </li>
            ))
          )}
        </ul>
      </div>

      <div>
        <span className="section-label">License</span>
        <p className="mt-1 leading-relaxed text-muted">{entry.license}</p>
      </div>

      <div>
        <span className="section-label">Verification check</span>
        <p className="mt-1 font-mono text-[10px] text-muted">
          {entry.verification}
        </p>
      </div>

      <div>
        <span className="section-label">Source</span>
        <a
          href={entry.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 flex items-center gap-1 break-all font-mono text-[10px] text-primary hover:underline"
        >
          <span>{entry.sourceUrl}</span>
          <ExternalLink className="size-2.5 shrink-0" />
        </a>
      </div>

      <div className="flex items-center gap-1.5 border-t border-border pt-2 text-[10.5px] text-muted-dim">
        <HardDrive className="size-3 shrink-0" />
        Engine data is stored in the app data directory.
      </div>
    </aside>
  );
}
