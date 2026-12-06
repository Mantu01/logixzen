"use client";

import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  Download,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import {
  AddonErrorBanner,
  AddonSlot,
  AddonTransferProgress,
} from "@/components/addons/addon-slot";
import {
  readSelectedChatModelId,
  syncDesktopAiToAddon,
  useDesktopAiModels,
  writeSelectedChatModelId,
} from "@/lib/addons/ai-models";
import {
  activateAssistantAddon,
  useAddonSlot,
  useAssistantProgress,
  useHasAddon,
  useInstalledAddons,
} from "@/lib/addons/use-addon-slot";
import {
  ASSISTANT_ADDON_ID,
  type AssistantPageContext,
} from "@/shared/addons";
import { DEFAULT_WORKSPACE_ID } from "@/lib/categories";
import { quoteIdent } from "@/lib/studio-sql";
import {
  splitScript,
  stripLeadingComments,
  stripSqlStringsAndComments,
} from "@/shared/sql";
import { MarkdownSqlActionsProvider } from "@/components/markdown";
import { useSqlStore } from "@/sql/useSqlStore";
import { readUiPref, writeUiPref } from "@/lib/native-storage";
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

const DRAWER_WIDTH_KEY = "logixzen.assistantDrawer.width";
const DEFAULT_DRAWER_WIDTH = 380;
const MIN_DRAWER_WIDTH = 280;

function readSavedDrawerWidth(): number {
  if (typeof window === "undefined") return DEFAULT_DRAWER_WIDTH;
  const raw = Number(readUiPref(DRAWER_WIDTH_KEY));
  if (!Number.isFinite(raw) || raw < MIN_DRAWER_WIDTH) {
    return DEFAULT_DRAWER_WIDTH;
  }
  const cap = Math.max(MIN_DRAWER_WIDTH, Math.floor(window.innerWidth * 0.5));
  return Math.min(cap, Math.round(raw));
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
          <Bot className={cn("size-3.5", ready && "text-primary")} />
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
  const router = useRouter();
  const slotEntries = useAddonSlot("ai.drawer");
  const installed = useHasAddon(ASSISTANT_ADDON_ID);
  const [drawerWidth, setDrawerWidth] = useState<number>(readSavedDrawerWidth);
  const [maxDrawerWidth, setMaxDrawerWidth] = useState<number>(560);
  const [resizing, setResizing] = useState(false);
  const [hasOpened, setHasOpened] = useState(context.open);
  if (context.open && !hasOpened) {
    setHasOpened(true);
  }
  const [chosenModelId, setChosenModelId] = useState<string>(() =>
    readSelectedChatModelId(),
  );
  const asideRef = useRef<HTMLElement | null>(null);
  const cleanupResizeRef = useRef<(() => void) | null>(null);
  const { config, views } = useDesktopAiModels();

  const activeChatModelId =
    chosenModelId && views.some((item) => item.id === chosenModelId)
      ? chosenModelId
      : config.defaultModelId || views[0]?.id || "";

  useEffect(() => {
    if (!context.open) return;
    const measureMax = (): void => {
      const parentWidth =
        asideRef.current?.parentElement?.getBoundingClientRect().width ??
        window.innerWidth;
      setMaxDrawerWidth(Math.max(MIN_DRAWER_WIDTH, Math.floor(parentWidth * 0.5)));
    };
    measureMax();
    window.addEventListener("resize", measureMax);
    return () => window.removeEventListener("resize", measureMax);
  }, [context.open]);

  useEffect(() => {
    if (!resizing) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
  }, [resizing]);

  useEffect(() => {
    return () => {
      cleanupResizeRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!context.open || !installed || slotEntries.length === 0) return;
    if (views.length === 0) return;
    void syncDesktopAiToAddon(config, true);
  }, [context.open, installed, slotEntries.length, config, views.length]);

  if (!hasOpened && !context.open) {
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
    writeUiPref(DRAWER_WIDTH_KEY, String(clamped));
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    cleanupResizeRef.current?.();
    const startX = event.clientX;
    const startWidth =
      asideRef.current?.getBoundingClientRect().width ?? drawerWidth;
    setResizing(true);

    const onMove = (moveEvent: PointerEvent): void => {
      commitWidth(startWidth + (startX - moveEvent.clientX));
    };

    const cleanup = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      cleanupResizeRef.current = null;
      setResizing(false);
    };

    cleanupResizeRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const enrichedContext: AssistantPageContext = {
    ...context,
    selectedModelId: activeChatModelId || undefined,
    models: views.map((entry) => ({
      id: entry.id,
      name: entry.name,
      providerName: entry.providerName,
      isDefault: entry.isDefault,
    })),
    onSelectModel: (nextId) => {
      setChosenModelId(nextId);
      writeSelectedChatModelId(nextId);
    },
    onOpenSettings: () => router.push("/settings?tab=assistant"),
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
    sampleTableRows:
      context.sampleTableRows ??
      (async (tableName, limit) => {
        const sqlState = useSqlStore.getState();
        const exact = sqlState.schema.find(
          (t) => t.name.toLowerCase() === tableName.toLowerCase(),
        );
        if (!exact || !window.logixzen) {
          return { columns: [], rows: [] };
        }
        const n = Math.max(1, Math.floor(limit));
        const ident = quoteIdent(exact.name, sqlState.activeDialect);
        const query =
          sqlState.activeDialect === "tsql"
            ? `SELECT TOP ${n} * FROM ${ident}`
            : `SELECT * FROM ${ident} LIMIT ${n}`;
        const results = await window.logixzen.database.execute(query);
        const ok = results.find((r) => !r.error && r.isSelect);
        if (!ok) {
          const err = results.find((r) => r.error)?.error;
          if (err) throw new Error(err);
          return { columns: [], rows: [] };
        }
        return { columns: ok.columns, rows: ok.rows };
      }),
    runReadQuery:
      context.runReadQuery ??
      (async (rawSql) => {
        const sqlState = useSqlStore.getState();
        if (!window.logixzen || !sqlState.engineInstalled) {
          throw new Error("No active SQL engine connected.");
        }
        const split = splitScript(rawSql, sqlState.activeDialect);
        if (split.error) {
          throw new Error(split.error);
        }
        if (split.statements.length === 0) {
          throw new Error("SQL query is empty.");
        }
        for (const stmt of split.statements) {
          const head = stripLeadingComments(stmt).trim().toUpperCase();
          const cleaned = stripSqlStringsAndComments(stmt, sqlState.activeDialect);
          const allowedStart =
            /^(SELECT|WITH|VALUES|SHOW|PRAGMA|EXPLAIN|DESCRIBE|DESC)\b/.test(head);
          const hasMutation =
            /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|MERGE|GRANT|REVOKE|ATTACH|DETACH|VACUUM|COPY|INTO\s+OUTFILE)\b/i.test(
              cleaned,
            );
          if (!allowedStart || hasMutation) {
            throw new Error(
              "Only read-only SELECT, WITH, PRAGMA, SHOW, and EXPLAIN queries are allowed from assistant tools.",
            );
          }
        }
        const results = await window.logixzen.database.execute(rawSql);
        const failed = results.find((r) => r.error !== undefined);
        if (failed?.error) {
          throw new Error(failed.error);
        }
        const target =
          results.filter((r) => r.isSelect || r.columns.length > 0).at(-1) ??
          results.at(-1);
        const rows = target?.rows ?? [];
        const columns =
          target?.columns && target.columns.length > 0
            ? target.columns
            : rows[0]
              ? Object.keys(rows[0])
              : [];
        return {
          columns,
          rows,
          rowCount: rows.length,
          executionTimeMs: target?.executionTimeMs ?? 0,
        };
      }),
    listNotes:
      context.listNotes ??
      (() => {
        const pack = usePackStore.getState();
        const wsId = pack.activeWorkspaceId || DEFAULT_WORKSPACE_ID;
        return pack.notes
          .filter((n) => (pack.noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) === wsId)
          .map(({ id, title, category, content }) => ({
            id,
            title,
            category,
            content,
          }));
      }),
  };

  const addonReady = installed && slotEntries.length > 0;

  return (
    <aside
      ref={asideRef}
      aria-hidden={!context.open}
      aria-label={!addonReady ? "AI Assistant setup drawer" : "AI Assistant drawer"}
      style={{ width: drawerWidth, maxWidth: "50%" }}
      className={cn(
        "relative flex h-full shrink-0 flex-col border-l border-border bg-surface max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:!w-full max-md:!max-w-[360px]",
        resizing && "select-none",
        !context.open && "hidden",
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize AI Assistant drawer"
        aria-valuemin={MIN_DRAWER_WIDTH}
        aria-valuemax={maxDrawerWidth}
        aria-valuenow={drawerWidth}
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
        <div className="min-h-0 flex-1">
          <MarkdownSqlActionsProvider
            value={
              context.page === "editor" || context.page === "practice"
                ? {
                    canNewTab: context.page === "editor",
                    onApply: context.applySql,
                    onRun: context.runSqlInWorkspace,
                  }
                : null
            }
          >
            <AddonSlot
              name="ai.drawer"
              context={enrichedContext as unknown as Record<string, unknown>}
            />
          </MarkdownSqlActionsProvider>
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
  const [progress, setProgress] = useAssistantProgress();
  const [error, setError] = useState<string | null>(null);

  const installOrEnable = async (): Promise<void> => {
    if (!window.logixzen?.addons) return;
    setError(null);
    setBusy(true);
    try {
      await activateAssistantAddon(record);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-surface-alt px-3">
        <div className="flex items-center gap-2">
          <Bot className="size-3.5 text-primary" />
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
          <li>· Connect any compatible AI provider Base URL and API key</li>
          <li>· Add multiple named models under each provider</li>
          <li>· API keys encrypted in OS keychain</li>
        </ul>

        {progress !== null ? <AddonTransferProgress progress={progress} /> : null}

        {error !== null ? <AddonErrorBanner message={error} /> : null}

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
            ? "Installing"
            : record
              ? "Enable AI Assistant"
              : "Download & Install"}
        </Button>
      </div>
    </div>
  );
}
