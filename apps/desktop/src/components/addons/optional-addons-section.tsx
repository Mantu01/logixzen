"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Download,
  Loader2,
  PackageCheck,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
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
import {
  useAssistantProgress,
  useInstalledAddons,
} from "@/lib/addons/use-addon-slot";
import {
  setInstalledAddonsSnapshot,
} from "@/lib/addons/registry";
import {
  ASSISTANT_ADDON_ID,
  OFFICIAL_ASSISTANT_URL,
} from "@/shared/addons";
import { formatBytes } from "@/shared/format";
import { errorMessage } from "@logixzen/ui/lib/utils";

function formatPositiveBytes(bytes: number): string {
  return bytes > 0 ? formatBytes(bytes) : "—";
}

export function OptionalAddonsSection(): React.ReactElement {
  const addons = useInstalledAddons();
  const assistantAddon = addons.find((item) => item.id === ASSISTANT_ADDON_ID);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progress, setProgress] = useAssistantProgress(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const api = window.logixzen?.addons;
    if (!api) return;
    void api
      .list()
      .then((list) => setInstalledAddonsSnapshot(list))
      .catch(() => undefined);
  }, []);

  const refreshAddons = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    const list = await api.list();
    setInstalledAddonsSnapshot(list);
  };

  const handleDownloadInstall = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyAction("download");
    try {
      await api.installFromUrl(OFFICIAL_ASSISTANT_URL);
      await refreshAddons();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  };

  const handleToggleEnabled = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api || !assistantAddon) return;
    setError(null);
    setBusyAction("toggle");
    try {
      if (assistantAddon.enabled) {
        await api.disable(assistantAddon.id);
      } else {
        await api.enable(assistantAddon.id);
      }
      await refreshAddons();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUninstall = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api || !assistantAddon) return;
    setError(null);
    setBusyAction("uninstall");
    try {
      await api.uninstall(assistantAddon.id, true);
      await refreshAddons();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const statusText = (() => {
    if (progress !== null) {
      if (progress.phase === "download") {
        return progress.determinate && progress.percent !== null
          ? `Installing ${progress.percent}% (${formatPositiveBytes(progress.downloadedBytes)} / ${formatPositiveBytes(progress.totalBytes)})`
          : `Downloading ${formatPositiveBytes(progress.downloadedBytes)}`;
      }
      if (progress.phase === "verify") return "Verifying signature";
      if (progress.phase === "extract") return "Extracting package";
      return "Activating AI Assistant";
    }
    if (assistantAddon === undefined) return "Not installed";
    if (assistantAddon.state === "failed") {
      return `Failed: ${assistantAddon.error ?? "Activation error"}`;
    }
    const mode = assistantAddon.enabled ? "Enabled" : "Disabled";
    return `Installed v${assistantAddon.version} · ${mode}`;
  })();

  const bridgeAvailable =
    typeof window !== "undefined" && window.logixzen?.addons !== undefined;

  return (
    <section id="addons" className="border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-alt px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="size-3.5 text-primary" />
            <h2 className="text-[13px] font-semibold text-foreground">
              Optional add-ons
            </h2>
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Extensions are downloaded from the signed catalog on demand and stay
            outside the base install.
          </p>
        </div>
        <Button asChild variant="outline" size="xs">
          <Link href="/settings?tab=assistant">AI Settings</Link>
        </Button>
      </div>

      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-3 border border-border bg-surface-alt/50 p-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-foreground">
                AI Assistant
              </span>
              <Badge
                variant={
                  assistantAddon?.state === "failed"
                    ? "destructive"
                    : assistantAddon?.enabled
                      ? "default"
                      : "secondary"
                }
                className="font-mono text-[10px]"
              >
                {statusText}
              </Badge>
            </div>
            <p className="text-[11.5px] leading-relaxed text-muted">
              Connect your preferred AI provider and use the assistant across
              Editor, Schema, Practice, and Notes.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {assistantAddon === undefined ? (
              <Button
                size="sm"
                disabled={!bridgeAvailable || busyAction !== null}
                onClick={() => void handleDownloadInstall()}
              >
                {busyAction === "download" ? (
                  <Loader2
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                Download &amp; Install
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!bridgeAvailable || busyAction !== null}
                  onClick={() => void handleToggleEnabled()}
                >
                  {busyAction === "toggle" ? (
                    <Loader2
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <PackageCheck data-icon="inline-start" />
                  )}
                  {assistantAddon.enabled ? "Disable" : "Enable"}
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href="/settings?tab=assistant">
                    <Settings2 data-icon="inline-start" />
                    Configure in Settings
                  </Link>
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!bridgeAvailable || busyAction !== null}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 data-icon="inline-start" />
                      Uninstall
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        Uninstall {assistantAddon.name}?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Removes the extension files and stored configuration from
                        this machine.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={() => void handleUninstall()}
                      >
                        Uninstall extension
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        </div>

        {progress !== null ? (
          <div className="flex flex-col gap-1 border border-border bg-surface-alt p-2.5">
            <div className="flex items-center justify-between font-mono text-[10.5px] text-muted">
              <span className="uppercase">{progress.phase}</span>
              <span className="tabular-nums">
                {progress.determinate && progress.percent !== null
                  ? `${progress.percent}%`
                  : formatPositiveBytes(progress.downloadedBytes)}
              </span>
            </div>
            <div className="h-1.5 w-full bg-border">
              <div
                className={
                  progress.determinate && progress.percent !== null
                    ? "h-full bg-primary transition-[width] duration-150"
                    : "h-full w-full animate-pulse bg-primary/60"
                }
                style={
                  progress.determinate && progress.percent !== null
                    ? { width: `${progress.percent}%` }
                    : undefined
                }
              />
            </div>
          </div>
        ) : null}

        {error !== null ? (
          <div className="flex items-start gap-2 border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11.5px] text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
