"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePackStore } from "@/stores/usePackStore";
import type { ProgressEvent } from "@/shared/engines";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { WorkspaceStatusBar } from "@logixzen/ui/components/workspace-shell";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0";

export function StatusBar(): React.ReactElement {
  const schema = useSqlStore((state) => state.schema);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const connectionStatus = useSqlStore((state) => state.connectionStatus);
  const hasEngine = useSqlStore((state) => state.engineInstalled);
  const autoConnect = useSqlStore((state) => state.autoConnect);

  const databases = usePackStore((state) => state.databases);
  const datasetName = databases.find(
    (item) => item.id === activeDatasetId,
  )?.name;

  const pathname = usePathname();
  const [activeJobEvent, setActiveJobEvent] = useState<ProgressEvent | null>(
    null,
  );

  useEffect(() => {
    if (!pathname || pathname === "/" || pathname.startsWith("/setup")) {
      return;
    }
    void autoConnect();
  }, [pathname, autoConnect]);

  useEffect(() => {
    const bridge = window.logixzen?.setup;
    if (!bridge) return;
    return bridge.subscribeProgress(setActiveJobEvent);
  }, []);

  const isConnecting = connectionStatus === "connecting";
  const isReady = connectionStatus === "ready" && isInitialized;
  const isFailed =
    hasEngine &&
    (connectionStatus === "failed" || connectionStatus === "needs-repair");
  const jobRunning =
    activeJobEvent !== null &&
    (activeJobEvent.status === "running" ||
      activeJobEvent.status === "queued" ||
      activeJobEvent.status === "waiting-for-user");

  const statusDotClass = isReady
    ? "bg-success"
    : isConnecting
      ? "bg-primary animate-pulse"
      : isFailed
        ? "bg-destructive"
        : "bg-muted-dim";

  const engineTooltip = isReady
    ? `Connected to ${activeEngineName} (${activeDialect})`
    : isConnecting
      ? `Connecting to ${activeEngineName}...`
      : isFailed
        ? `${activeEngineName} needs attention — open Databases to verify or repair`
        : "No active engine running";

  return (
    <WorkspaceStatusBar
      statusDotClass={statusDotClass}
      engineName={activeEngineName}
      dialectLabel={hasEngine ? activeDialect : undefined}
      engineTooltip={engineTooltip}
      datasetLabel={datasetName ?? "No database"}
      datasetTooltip={
        datasetName
          ? `Active database: ${datasetName}`
          : "No active database selected"
      }
      tableCount={schema.length}
      versionLabel={`v${APP_VERSION}`}
      versionTooltip={`LogixZen Desktop v${APP_VERSION}`}
      leftExtras={
        <>
          {isFailed && hasEngine ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/engines"
                  className="flex items-center gap-1 border-l border-border pl-3 text-destructive hover:underline"
                >
                  <AlertTriangle className="size-2.5" />
                  Repair in Engines
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top">
                Open Engines to diagnose and repair engine connection
              </TooltipContent>
            </Tooltip>
          ) : null}

          {!hasEngine ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/setup"
                  className="flex items-center gap-1 border-l border-border pl-3 text-warning hover:underline"
                >
                  <AlertTriangle className="size-2.5" />
                  Install an engine
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top">
                Install a local SQL engine to execute queries
              </TooltipContent>
            </Tooltip>
          ) : null}

          {jobRunning && activeJobEvent ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/engines"
                  className="flex min-w-0 items-center gap-1.5 border-l border-border pl-3 text-primary hover:underline"
                >
                  <Spinner className="size-2.5 shrink-0" />
                  <span className="max-w-56 truncate">
                    {activeJobEvent.activity}
                  </span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="top">
                Background setup job running — click to view progress
              </TooltipContent>
            </Tooltip>
          ) : null}
        </>
      }
    />
  );
}
