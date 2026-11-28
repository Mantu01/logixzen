"use client";

import Link from "next/link";
import { useState } from "react";
import { RefreshCw, ShieldCheck, Terminal } from "lucide-react";
import type {
  EngineCatalogEntry,
  EngineOptionId,
  InstallationRecord,
} from "@/shared/engines";
import { dialectLabel } from "@/shared/dialect-sql";
import { Button } from "@logixzen/ui/components/ui/button";
import { Panel } from "@logixzen/ui/components/panel";
import { StatusChip, type StatusTone } from "@logixzen/ui/components/ui/status-chip";
import { statusLabel } from "@/lib/engine-status";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";

interface ActiveConnectionCardProps {
  activeOptionId: EngineOptionId | null;
  activeDatabase: string | null;
  activeEntry: EngineCatalogEntry | null;
  activeRecord: InstallationRecord | null;
  onVerify: (optionId: EngineOptionId) => Promise<void>;
  isBusy?: boolean;
}

function statusTone(status: InstallationRecord["status"]): StatusTone {
  if (status === "ready") return "success";
  if (status === "needs-repair" || status === "failed") return "warning";
  return "neutral";
}

export function ActiveConnectionCard({
  activeOptionId,
  activeDatabase,
  activeEntry,
  activeRecord,
  onVerify,
  isBusy = false,
}: ActiveConnectionCardProps): React.ReactElement {
  const [testing, setTesting] = useState(false);

  const status = activeRecord?.status ?? "not-installed";
  const targetValue =
    activeRecord?.port !== undefined
      ? `127.0.0.1:${activeRecord.port}`
      : (activeRecord?.dataLocation ?? "—");

  const handleTest = async (): Promise<void> => {
    if (!activeOptionId) return;
    setTesting(true);
    try {
      await onVerify(activeOptionId);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Panel
      title="Active connection"
      description="SQL Editor, Schema, and Practice grade queries against this connection."
      actions={
        <>
          <StatusChip tone={statusTone(status)}>
            {statusLabel(status)}
          </StatusChip>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleTest()}
            disabled={testing || isBusy || !activeOptionId}
            className="h-7 border-border px-2 text-[11px]"
          >
            <RefreshCw
              data-icon="inline-start"
              className={cn(testing && "animate-spin")}
            />
            Test
          </Button>
          <Button asChild size="sm" className="h-7 px-2.5 text-[11px]">
            <Link href="/playground">
              <Terminal data-icon="inline-start" />
              Open editor
            </Link>
          </Button>
        </>
      }
    >
      <dl className="grid grid-cols-1 divide-y divide-border border-b border-border sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <Meta label="Engine">
          {activeEntry?.displayName ?? activeOptionId ?? "None"}
        </Meta>
        <Meta label="Database" mono>
          {activeDatabase ?? "None selected"}
        </Meta>
        <Meta
          label="Target"
          mono
          tooltip={targetValue !== "—" ? targetValue : undefined}
        >
          {targetValue}
        </Meta>
        <Meta label="Dialect" mono>
          {activeEntry ? dialectLabel(activeEntry.dialect) : "—"}
        </Meta>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
        {activeRecord?.lastVerification ? (
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
            <ShieldCheck className="size-3.5 shrink-0 text-success" />
            <span className="truncate">
              Verified{" "}
              {new Date(
                activeRecord.lastVerification.checkedAt,
              ).toLocaleTimeString()}
              {" · "}
              {activeRecord.lastVerification.detail ?? "Connected"}
            </span>
          </span>
        ) : (
          <span className="text-[11px] text-muted-dim">
            Connection has not been verified yet.
          </span>
        )}
      </div>
    </Panel>
  );
}

function Meta({
  label,
  mono = false,
  tooltip,
  children,
}: {
  label: string;
  mono?: boolean;
  tooltip?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const valueNode = (
    <dd
      className={cn(
        "mt-0.5 truncate text-[11.5px] text-foreground",
        mono && "font-mono",
      )}
    >
      {children}
    </dd>
  );

  return (
    <div className="min-w-0 px-3 py-2">
      <dt className="text-[9.5px] font-medium uppercase tracking-wider text-muted-dim">
        {label}
      </dt>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>{valueNode}</TooltipTrigger>
          <TooltipContent className="max-w-sm break-all font-mono text-[11px]">
            {tooltip}
          </TooltipContent>
        </Tooltip>
      ) : (
        valueNode
      )}
    </div>
  );
}
