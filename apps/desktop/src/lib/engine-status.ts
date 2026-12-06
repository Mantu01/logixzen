import type { InstallMethod, InstallationRecord, LifecycleStatus } from "@/shared/engines";

const STATUS_LABELS: Record<LifecycleStatus, string> = {
  "not-installed": "Not installed",
  installing: "Installing",
  ready: "Running",
  stopped: "Stopped",
  "needs-repair": "Needs repair",
  failed: "Failed",
};

const METHOD_LABELS: Record<InstallMethod, string> = {
  bundled: "Bundled",
  driver: "On-demand pack",
  native: "Local server",
  "native-windows": "Windows service",
  "native-macos": "macOS service",
};

export type EngineStatusTone = "neutral" | "success" | "warning" | "info";

export function statusLabel(status: LifecycleStatus): string {
  return STATUS_LABELS[status];
}

export function statusTone(status: LifecycleStatus): EngineStatusTone {
  if (status === "ready") return "success";
  if (status === "needs-repair" || status === "failed") return "warning";
  if (status === "not-installed" || status === "stopped") return "neutral";
  return "info";
}

export function engineTarget(record: Pick<InstallationRecord, "port" | "dataLocation"> | null | undefined): string {
  return record?.port !== undefined
    ? `127.0.0.1:${record.port}`
    : (record?.dataLocation ?? "—");
}

export function methodLabel(method: InstallMethod): string {
  return METHOD_LABELS[method];
}
