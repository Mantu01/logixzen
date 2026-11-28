"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Download,
  FolderOpen,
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
import { useInstalledAddons } from "@/lib/addons/use-addon-slot";
import {
  setInstalledAddonsSnapshot,
} from "@/lib/addons/registry";
import {
  ASSISTANT_ADDON_ID,
  type AddonInstallProgress,
} from "@/shared/addons";
import { errorMessage } from "@logixzen/ui/lib/utils";

const OFFICIAL_ASSISTANT_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/desktop/addons/com.logixzen.ai-assistant.lzxaddon";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OptionalAddonsSection(): React.ReactElement {
  const addons = useInstalledAddons();
  const assistantAddon = addons.find((item) => item.id === ASSISTANT_ADDON_ID);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progress, setProgress] = useState<AddonInstallProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const api = window.logixzen?.addons;
    if (!api) return;
    void api
      .list()
      .then((list) => setInstalledAddonsSnapshot(list))
      .catch(() => undefined);
    return api.onProgress((event) => {
      if (
        event.id === ASSISTANT_ADDON_ID ||
        event.url === OFFICIAL_ASSISTANT_URL ||
        event.id === undefined
      ) {
        setProgress(event);
      }
    });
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
    setProgress({
      id: ASSISTANT_ADDON_ID,
      url: OFFICIAL_ASSISTANT_URL,
      phase: "download",
      downloadedBytes: 0,
      totalBytes: 0,
      percent: null,
      determinate: false,
    });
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

  const handleInstallFile = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyAction("file");
    try {
      const result = await api.install();
      if (result !== null) {
        await refreshAddons();
      }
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
          ? `Installing ${progress.percent}% (${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)})`
          : `Downloading ${formatBytes(progress.downloadedBytes)}`;
      }
      if (progress.phase === "verify") return "Verifying signature";
      if (progress.phase === "extract") return "Extracting archive";
      return "Activating add-on";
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
              Optional Add-ons
            </h2>
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Install signed `.lzxaddon` extensions on demand without adding weight
            to the base installer.
          </p>
        </div>
        <Button asChild variant="outline" size="xs">
          <Link href="/settings?tab=addons">Manage all add-ons</Link>
        </Button>
      </div>

      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-3 border border-border bg-surface-alt/50 p-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-foreground">
                Assistant Add-on
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">
                {ASSISTANT_ADDON_ID}
              </Badge>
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
              Contextual SQL drafting, query explanation, schema review, and
              study assistance inside a right-hand drawer on Editor, Schema,
              Practice, and Notes.
            </p>
            {assistantAddon !== undefined ? (
              <p className="font-mono text-[10.5px] text-muted-dim">
                Disk usage: {formatBytes(assistantAddon.bytesOnDisk)} ·
                Permissions:{" "}
                {assistantAddon.permissions.length > 0
                  ? assistantAddon.permissions.join(", ")
                  : "none"}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {assistantAddon === undefined ? (
              <>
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
                  Download & Install
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!bridgeAvailable || busyAction !== null}
                  onClick={() => void handleInstallFile()}
                >
                  {busyAction === "file" ? (
                    <Loader2
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <FolderOpen data-icon="inline-start" />
                  )}
                  Install .lzxaddon file…
                </Button>
              </>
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
                        Removes the add-on files and stored configuration from
                        this machine.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={() => void handleUninstall()}
                      >
                        Uninstall add-on
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        </div>

        {progress !== null ? (
          <div className="space-y-1 border border-border bg-surface-alt p-2.5">
            <div className="flex items-center justify-between font-mono text-[10.5px] text-muted">
              <span className="uppercase">{progress.phase}</span>
              <span>
                {progress.determinate && progress.percent !== null
                  ? `${progress.percent}%`
                  : formatBytes(progress.downloadedBytes)}
              </span>
            </div>
            <div className="h-1.5 w-full bg-border">
              <div
                className="h-full bg-primary transition-[width] duration-150"
                style={{
                  width:
                    progress.determinate && progress.percent !== null
                      ? `${progress.percent}%`
                      : "35%",
                }}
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
