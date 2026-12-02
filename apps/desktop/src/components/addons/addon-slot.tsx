"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import type { AddonInstallProgress, AddonSlotContext, SlotName } from "@/shared/addons";
import { formatBytes } from "@/shared/format";
import { useAddonSlot } from "@/lib/addons/use-addon-slot";

export function AddonTransferProgress({
  progress,
}: {
  progress: AddonInstallProgress;
}): React.ReactElement {
  const knownPercent = progress.determinate && progress.percent !== null;
  const label = knownPercent
    ? `${progress.percent}%`
    : progress.downloadedBytes > 0
      ? formatBytes(progress.downloadedBytes)
      : "Working";

  return (
    <div className="flex flex-col gap-1 border border-border bg-surface-alt p-2.5">
      <div className="flex items-center justify-between font-mono text-[10.5px] text-muted">
        <span className="uppercase">{progress.phase}</span>
        <span className="tabular-nums">{label}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`Add-on ${progress.phase}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={knownPercent ? (progress.percent ?? 0) : undefined}
        className="h-1.5 w-full overflow-hidden border border-border bg-surface"
      >
        <div
          className={
            knownPercent
              ? "h-full bg-primary transition-[width] duration-150"
              : "h-full w-full animate-pulse bg-primary/60"
          }
          style={knownPercent ? { width: `${progress.percent}%` } : undefined}
        />
      </div>
    </div>
  );
}

export function AddonErrorBanner({
  message,
  className,
}: {
  message: string;
  className?: string;
}): React.ReactElement {
  return (
    <Alert variant="destructive" className={className}>
      <AlertTriangle className="size-3.5" />
      <AlertDescription className="min-w-0 break-words text-[11.5px]">
        {message}
      </AlertDescription>
    </Alert>
  );
}

interface AddonErrorBoundaryProps {
  addonId: string;
  children: React.ReactNode;
}

interface AddonErrorBoundaryState {
  failed: boolean;
}

class AddonErrorBoundary extends React.Component<
  AddonErrorBoundaryProps,
  AddonErrorBoundaryState
> {
  constructor(props: AddonErrorBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): AddonErrorBoundaryState {
    return { failed: true };
  }

  override componentDidUpdate(prevProps: AddonErrorBoundaryProps): void {
    if (prevProps.addonId !== this.props.addonId && this.state.failed) {
      this.setState({ failed: false });
    }
  }

  override componentDidCatch(error: Error): void {
    console.error(`[addon:${this.props.addonId}] slot render error`, error);
  }

  override render(): React.ReactNode {
    if (this.state.failed) {
      return (
        <AddonErrorBanner
          message={`Extension "${this.props.addonId}" encountered a display error. Try reloading or reinstalling it from Settings.`}
          className="m-3"
        />
      );
    }
    return this.props.children;
  }
}

export function AddonSlot({
  name,
  context = {},
  fallback = null,
}: {
  name: SlotName;
  context?: AddonSlotContext;
  fallback?: React.ReactNode;
}): React.ReactNode {
  const entries = useAddonSlot(name);
  if (entries.length === 0) {
    return fallback;
  }

  return (
    <>
      {entries.map((entry, index) => (
        <AddonErrorBoundary
          key={`${entry.addonId}-${entry.slot}-${index}`}
          addonId={entry.addonId}
        >
          {entry.render(context) as React.ReactNode}
        </AddonErrorBoundary>
      ))}
    </>
  );
}
