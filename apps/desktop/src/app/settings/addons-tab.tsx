"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpCircle,
  ExternalLink,
  FolderOpen,
  Loader2,
  Package,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@logixzen/ui/components/ui/card";
import { Switch } from "@logixzen/ui/components/ui/switch";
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
import { setInstalledAddonsSnapshot } from "@/lib/addons/registry";
import type { AddonUpdateInfo } from "@/shared/addons";
import { errorMessage } from "@logixzen/ui/lib/utils";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AddonsTab(): React.ReactElement {
  const addons = useInstalledAddons();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updates, setUpdates] = useState<AddonUpdateInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const bridgeAvailable =
    typeof window !== "undefined" && window.logixzen?.addons !== undefined;

  useEffect(() => {
    const api = window.logixzen?.addons;
    if (!api) return;
    void api
      .list()
      .then((list) => setInstalledAddonsSnapshot(list))
      .catch(() => undefined);
  }, []);

  const reload = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setInstalledAddonsSnapshot(await api.list());
  };

  const handleInstallFile = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyId("__file__");
    try {
      const res = await api.install();
      if (res !== null) {
        await reload();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggle = async (id: string, nextEnabled: boolean): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyId(id);
    try {
      if (nextEnabled) {
        await api.enable(id);
      } else {
        await api.disable(id);
      }
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (id: string): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyId(id);
    try {
      await api.uninstall(id, true);
      setUpdates((prev) => prev.filter((item) => item.id !== id));
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckUpdates = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setCheckingUpdates(true);
    try {
      setUpdates(await api.checkForUpdates());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleApplyUpdate = async (update: AddonUpdateInfo): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusyId(update.id);
    try {
      await api.installFromUrl(update.downloadUrl, update.sha256);
      setUpdates((prev) => prev.filter((item) => item.id !== update.id));
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle>Installed Add-ons</CardTitle>
          <CardDescription>
            Signed feature extensions and database driver packs installed on
            this machine.
          </CardDescription>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!bridgeAvailable || checkingUpdates || busyId !== null}
                onClick={() => void handleCheckUpdates()}
              >
                {checkingUpdates ? (
                  <Loader2 data-icon="inline-start" className="animate-spin" />
                ) : (
                  <RefreshCw data-icon="inline-start" />
                )}
                Check updates
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!bridgeAvailable || busyId !== null}
                onClick={() => void handleInstallFile()}
              >
                <FolderOpen data-icon="inline-start" />
                Install .lzxaddon…
              </Button>
              <Button asChild size="sm">
                <Link href="/import#addons">
                  <ExternalLink data-icon="inline-start" />
                  Data Hub
                </Link>
              </Button>
            </div>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-4">
          {error !== null ? (
            <div className="flex items-start gap-2 border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11.5px] text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
          ) : null}

          {addons.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 border border-dashed border-border bg-surface-alt/40 px-4 py-8 text-center">
              <Package className="size-6 text-muted-dim" />
              <p className="text-[12.5px] font-medium text-foreground">
                No add-ons installed
              </p>
              <p className="max-w-md text-[11.5px] text-muted-dim">
                Install optional feature packs in Data Hub or database drivers
                from the Engines screen.
              </p>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border border border-border">
              {addons.map((addon) => {
                const pendingUpdate = updates.find((u) => u.id === addon.id);
                const busy = busyId === addon.id;
                return (
                  <div
                    key={addon.id}
                    className="flex flex-col gap-3 bg-surface p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-foreground">
                          {addon.name}
                        </span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          v{addon.version}
                        </Badge>
                        <Badge variant="secondary" className="font-mono text-[10px] uppercase">
                          {addon.kind}
                        </Badge>
                        <Badge
                          variant={
                            addon.state === "failed"
                              ? "destructive"
                              : addon.state === "active"
                                ? "default"
                                : "secondary"
                          }
                          className="font-mono text-[10px] uppercase"
                        >
                          {addon.state}
                        </Badge>
                      </div>
                      <p className="text-[11.5px] text-muted">
                        {addon.description}
                      </p>
                      <p className="font-mono text-[10px] text-muted-dim">
                        {addon.id} · {formatBytes(addon.bytesOnDisk)} ·
                        Permissions:{" "}
                        {addon.permissions.length > 0
                          ? addon.permissions.join(", ")
                          : "none"}
                      </p>
                      {addon.error !== undefined ? (
                        <p className="text-[11px] text-destructive">
                          {addon.error}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-3">
                      {pendingUpdate !== undefined ? (
                        <Button
                          size="xs"
                          disabled={busy}
                          onClick={() => void handleApplyUpdate(pendingUpdate)}
                        >
                          <ArrowUpCircle data-icon="inline-start" />
                          Update to v{pendingUpdate.latestVersion}
                        </Button>
                      ) : null}

                      <div className="flex items-center gap-2">
                        <Switch
                          checked={addon.enabled}
                          disabled={busy || !bridgeAvailable}
                          aria-label={`Toggle ${addon.name}`}
                          onCheckedChange={(checked) =>
                            void handleToggle(addon.id, checked)
                          }
                        />
                        <span className="w-14 text-[11px] text-muted">
                          {addon.enabled ? "Enabled" : "Disabled"}
                        </span>
                      </div>

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={busy || !bridgeAvailable}
                            aria-label={`Uninstall ${addon.name}`}
                            className="text-muted-dim hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              Uninstall {addon.name}?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              Removes package files and stored add-on state from
                              disk.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => void handleUninstall(addon.id)}
                            >
                              Uninstall
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
