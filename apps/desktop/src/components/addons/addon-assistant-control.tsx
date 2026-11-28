"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import { AlertTriangle, Download, FolderOpen, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { AddonSlot } from "@/components/addons/addon-slot";
import { setInstalledAddonsSnapshot } from "@/lib/addons/registry";
import {
  useAddonSlot,
  useHasAddon,
  useInstalledAddons,
} from "@/lib/addons/use-addon-slot";
import {
  ASSISTANT_ADDON_ID,
  type AddonInstallProgress,
  type AssistantPageContext,
} from "@/shared/addons";
import { OFFICIAL_ASSISTANT_URL } from "@/components/addons/optional-addons-section";
import { useProgressStore } from "@/stores/useProgressStore";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

export function AddonAssistantControl({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}): React.ReactElement {
  const slotEntries = useAddonSlot("ai.drawer");
  const installed = useHasAddon(ASSISTANT_ADDON_ID);
  const ready = installed && slotEntries.length > 0;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onToggle}
          aria-label={
            ready
              ? open
                ? "Close AI Assistant"
                : "Open AI Assistant"
              : open
                ? "Close AI Assistant setup"
                : "Install and open AI Assistant"
          }
          aria-pressed={open}
          className={cn(
            "flex h-7 items-center gap-1 border px-2 font-mono text-[10.5px] transition-colors",
            open
              ? "border-primary bg-primary/15 text-primary"
              : ready
                ? "border-border bg-surface-alt text-foreground hover:border-primary/50"
                : "border-border bg-surface-alt text-muted hover:border-primary/50 hover:text-foreground",
            className,
          )}
        >
          <Sparkles className={cn("size-3.5", ready && "text-primary")} />
          <span>AI</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {ready
          ? open
            ? "Close AI Assistant"
            : "Open AI Assistant"
          : "Install AI Assistant (~45 KB)"}
      </TooltipContent>
    </Tooltip>
  );
}

export function ContextualAssistantDrawer({
  context,
}: {
  context: AssistantPageContext;
}): React.ReactNode {
  const slotEntries = useAddonSlot("ai.drawer");
  const installed = useHasAddon(ASSISTANT_ADDON_ID);

  if (!context.open) {
    return null;
  }

  if (!installed || slotEntries.length === 0) {
    return (
      <aside
        aria-label="AI Assistant setup drawer"
        className="flex h-full w-full max-w-[360px] shrink-0 flex-col border-l border-border bg-surface max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 md:w-[340px] lg:w-[380px]"
      >
        <QuickAssistantInstallCard onClose={context.onClose} />
      </aside>
    );
  }

  const enrichedContext: AssistantPageContext = {
    ...context,
    getProgressSummary:
      context.getProgressSummary ??
      (() => {
        const progress = useProgressStore.getState();
        return {
          solved: progress.solvedQuestions.size,
          points: progress.totalPoints,
          streak: progress.streak.currentStreak,
        };
      }),
  };

  return (
    <aside
      aria-label="AI Assistant drawer"
      className="flex h-full w-full max-w-[360px] shrink-0 flex-col border-l border-border bg-surface max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 md:w-[340px] lg:w-[380px]"
    >
      <AddonSlot
        name="ai.drawer"
        context={enrichedContext as unknown as Record<string, unknown>}
      />
    </aside>
  );
}

function QuickAssistantInstallCard({
  onClose,
}: {
  onClose: () => void;
}): React.ReactElement {
  const addons = useInstalledAddons();
  const record = addons.find((item) => item.id === ASSISTANT_ADDON_ID);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AddonInstallProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const api = window.logixzen?.addons;
    if (!api) return;
    return api.onProgress((event) => {
      if (event.id === ASSISTANT_ADDON_ID || event.id === undefined) {
        setProgress(event);
      }
    });
  }, []);

  const installOrEnable = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusy(true);
    try {
      if (record !== undefined && !record.enabled) {
        await api.enable(record.id);
      } else {
        await api.installFromUrl(OFFICIAL_ASSISTANT_URL);
      }
      setInstalledAddonsSnapshot(await api.list());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const installFile = async (): Promise<void> => {
    const api = window.logixzen?.addons;
    if (!api) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api.install();
      if (res !== null) {
        setInstalledAddonsSnapshot(await api.list());
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-surface text-foreground">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-surface-alt px-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-3.5 text-primary" />
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-primary">
            AI Assistant
          </span>
        </div>
        <button
          type="button"
          aria-label="Close AI Assistant drawer"
          onClick={onClose}
          className="flex size-6 items-center justify-center text-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-center gap-4 p-5">
        <div className="space-y-1.5">
          <h2 className="text-[14px] font-semibold text-foreground">
            {record ? "Enable AI Assistant" : "Install AI Assistant"}
          </h2>
          <p className="text-[12px] leading-relaxed text-muted">
            Lightweight (~45 KB) OpenAI-compatible SQL copilot. Draft queries,
            explain errors, review schemas, and ask questions using your own API
            key or local Ollama/LM Studio endpoint.
          </p>
        </div>

        <ul className="space-y-1 border border-border bg-surface-alt/50 p-3 font-mono text-[10.5px] text-muted">
          <li>· OpenAI, OpenRouter, Ollama &amp; custom Base URLs</li>
          <li>· Credentials encrypted in OS keychain</li>
          <li>· Downloaded on demand to keep app compact</li>
        </ul>

        {progress !== null ? (
          <div className="space-y-1 border border-border bg-surface-alt p-2.5">
            <div className="flex justify-between font-mono text-[10px] text-muted">
              <span className="uppercase">{progress.phase}</span>
              <span>
                {progress.determinate && progress.percent !== null
                  ? `${progress.percent}%`
                  : "Working…"}
              </span>
            </div>
            <div className="h-1.5 w-full bg-border">
              <div
                className="h-full bg-primary transition-[width] duration-150"
                style={{
                  width:
                    progress.determinate && progress.percent !== null
                      ? `${progress.percent}%`
                      : "45%",
                }}
              />
            </div>
          </div>
        ) : null}

        {error !== null ? (
          <div className="flex items-start gap-2 border border-destructive/40 bg-destructive/10 p-2.5 text-[11px] text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{error}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void installOrEnable()}
            className="w-full"
          >
            {busy ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <Download data-icon="inline-start" />
            )}
            {busy
              ? "Installing…"
              : record
                ? "Enable AI Assistant"
                : "Download & Install (~45 KB)"}
          </Button>
          {!record ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void installFile()}
              className="w-full"
            >
              <FolderOpen data-icon="inline-start" />
              Install from .lzxaddon file…
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
