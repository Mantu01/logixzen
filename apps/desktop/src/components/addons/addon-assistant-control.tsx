"use client";

import * as React from "react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FolderOpen,
  Loader2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { AddonSlot } from "@/components/addons/addon-slot";
import { setInstalledAddonsSnapshot } from "@/lib/addons/registry";
import {
  syncModelToAddon,
  useDesktopAiModels,
} from "@/lib/addons/ai-models";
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

const DRAWER_WIDTH_KEY = "logixzen.assistantDrawer.width";
const DEFAULT_DRAWER_WIDTH = 380;
const MIN_DRAWER_WIDTH = 280;

function readSavedDrawerWidth(): number {
  if (typeof window === "undefined") return DEFAULT_DRAWER_WIDTH;
  const raw = Number(window.localStorage.getItem(DRAWER_WIDTH_KEY));
  if (!Number.isFinite(raw) || raw < MIN_DRAWER_WIDTH) {
    return DEFAULT_DRAWER_WIDTH;
  }
  const cap = Math.max(MIN_DRAWER_WIDTH, Math.floor(window.innerWidth * 0.5));
  return Math.min(cap, Math.round(raw));
}

function AssistantSvgIcon({ className }: { className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M8 1.5L9.65 6.35L14.5 8L9.65 9.65L8 14.5L6.35 9.65L1.5 8L6.35 6.35L8 1.5Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="miter"
      />
      <rect x="7.25" y="7.25" width="1.5" height="1.5" fill="currentColor" />
    </svg>
  );
}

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
  const label = ready
    ? open
      ? "Close AI Assistant"
      : "AI Assistant"
    : open
      ? "Close AI Assistant setup"
      : "Install AI Assistant";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onToggle}
          aria-label={label}
          aria-pressed={open}
          className={cn(
            "flex size-7 items-center justify-center border transition-colors",
            open
              ? "border-primary bg-primary/15 text-primary"
              : ready
                ? "border-border bg-surface-alt text-foreground hover:border-primary/50"
                : "border-border bg-surface-alt text-muted hover:border-primary/50 hover:text-foreground",
            className,
          )}
        >
          <AssistantSvgIcon className={cn("size-3.5", ready && "text-primary")} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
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
  const [drawerWidth, setDrawerWidth] = useState<number>(readSavedDrawerWidth);
  const [resizing, setResizing] = useState(false);
  const [chosenModelId, setChosenModelId] = useState<string>("");
  const asideRef = useRef<HTMLElement | null>(null);
  const { config, views } = useDesktopAiModels();

  const activeChatModelId =
    chosenModelId && views.some((item) => item.id === chosenModelId)
      ? chosenModelId
      : config.defaultModelId || views[0]?.id || "";

  useEffect(() => {
    if (!context.open || !installed || slotEntries.length === 0) return;
    if (config.models.length === 0) return;
    void syncModelToAddon(config, activeChatModelId);
  }, [context.open, installed, slotEntries.length, config, activeChatModelId]);

  if (!context.open) {
    return null;
  }

  const maxAllowedWidth = (): number => {
    const parentWidth =
      asideRef.current?.parentElement?.getBoundingClientRect().width ??
      (typeof window !== "undefined" ? window.innerWidth : 1200);
    return Math.max(MIN_DRAWER_WIDTH, Math.floor(parentWidth * 0.5));
  };

  const commitWidth = (next: number): void => {
    const clamped = Math.max(MIN_DRAWER_WIDTH, Math.min(maxAllowedWidth(), Math.round(next)));
    setDrawerWidth(clamped);
    try {
      window.localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped));
    } catch {}
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth =
      asideRef.current?.getBoundingClientRect().width ?? drawerWidth;
    setResizing(true);
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (moveEvent: PointerEvent): void => {
      commitWidth(startWidth + (startX - moveEvent.clientX));
    };

    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setResizing(false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const enrichedContext: AssistantPageContext = {
    ...context,
    selectedModelId: activeChatModelId || undefined,
    hideModelPicker: true,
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

  const addonReady = installed && slotEntries.length > 0;

  return (
    <aside
      ref={asideRef}
      aria-label={!addonReady ? "AI Assistant setup drawer" : "AI Assistant drawer"}
      style={{ width: drawerWidth, maxWidth: "50%" }}
      className={cn(
        "relative flex h-full shrink-0 flex-col border-l border-border bg-surface max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:!w-full max-md:!max-w-[360px]",
        resizing && "select-none",
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize AI Assistant drawer"
        tabIndex={0}
        onPointerDown={startResize}
        onDoubleClick={() => commitWidth(DEFAULT_DRAWER_WIDTH)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            commitWidth(drawerWidth + 24);
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            commitWidth(drawerWidth - 24);
          }
        }}
        className={cn(
          "absolute inset-y-0 -left-0.5 z-20 hidden w-1.5 cursor-col-resize transition-colors hover:bg-primary/60 focus-visible:bg-primary/60 focus-visible:outline-none md:block",
          resizing && "bg-primary/70",
        )}
      />
      {!addonReady ? (
        <QuickAssistantInstallCard onClose={context.onClose} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-alt px-2.5">
            {views.length > 0 ? (
              <Select
                value={activeChatModelId}
                onValueChange={(nextId) => {
                  setChosenModelId(nextId);
                  void syncModelToAddon(config, nextId);
                }}
              >
                <SelectTrigger
                  aria-label="Chat model"
                  className="h-6 min-w-0 flex-1 border-border bg-surface px-2 font-mono text-[11px]"
                >
                  <SelectValue placeholder="Choose model" />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    {views.map((entry) => (
                      <SelectItem
                        key={entry.id}
                        value={entry.id}
                        className="font-mono text-[11px]"
                      >
                        {entry.name}
                        {entry.isDefault ? " (Default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            ) : (
              <Link
                href="/settings?tab=assistant"
                className="truncate font-mono text-[11px] text-primary hover:underline"
              >
                + Add AI models in Settings
              </Link>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/settings?tab=assistant"
                  aria-label="Manage AI models"
                  className="flex size-6 shrink-0 items-center justify-center border border-border bg-surface text-muted hover:border-primary/50 hover:text-foreground"
                >
                  <SlidersHorizontal className="size-3" />
                </Link>
              </TooltipTrigger>
              <TooltipContent side="bottom">Manage AI models</TooltipContent>
            </Tooltip>
          </div>
          <div className="min-h-0 flex-1">
            <AddonSlot
              name="ai.drawer"
              context={enrichedContext as unknown as Record<string, unknown>}
            />
          </div>
        </div>
      )}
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
      const outcome = await api.install();
      if (outcome !== null) {
        setInstalledAddonsSnapshot(await api.list());
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-surface-alt px-3">
        <div className="flex items-center gap-2">
          <AssistantSvgIcon className="size-3.5 text-primary" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-foreground">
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
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[14px] font-semibold text-foreground">
            {record ? "Enable AI Assistant" : "Install AI Assistant"}
          </h2>
          <p className="text-[12px] leading-relaxed text-muted">
            Draft SQL queries, explain errors, review schemas, and ask questions
            using your own AI provider keys or local endpoints.
          </p>
        </div>

        <ul className="flex flex-col gap-1 border border-border bg-surface-alt/50 p-3 font-mono text-[10.5px] text-muted">
          <li>· OpenAI, Anthropic, Gemini, OpenRouter &amp; local URLs</li>
          <li>· Configure multiple models with a default profile</li>
          <li>· Credentials encrypted in OS keychain</li>
        </ul>

        {progress !== null ? (
          <div className="flex flex-col gap-1 border border-border bg-surface-alt p-2.5">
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
                : "Download & Install"}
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
              Install from file…
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
