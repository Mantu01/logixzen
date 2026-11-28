"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { AddonSlot } from "@/components/addons/addon-slot";
import {
  useAddonSlot,
  useHasAddon,
} from "@/lib/addons/use-addon-slot";
import {
  ASSISTANT_ADDON_ID,
  type AssistantPageContext,
} from "@/shared/addons";
import { useProgressStore } from "@/stores/useProgressStore";
import { cn } from "@logixzen/ui/lib/utils";

export function AddonAssistantControl({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}): React.ReactElement {
  const router = useRouter();
  const slotEntries = useAddonSlot("ai.drawer");
  const installed = useHasAddon(ASSISTANT_ADDON_ID);
  const available = installed && slotEntries.length > 0;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => {
            if (!available) {
              router.push("/import#addons");
              return;
            }
            onToggle();
          }}
          aria-label={
            available
              ? open
                ? "Close assistant drawer"
                : "Open assistant drawer"
              : "Assistant add-on not installed"
          }
          aria-pressed={available ? open : undefined}
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center border transition-colors",
            available
              ? open
                ? "border-primary bg-primary/15 text-primary"
                : "border-border bg-surface-alt text-muted hover:border-primary/40 hover:text-foreground"
              : "border-border bg-surface-alt text-muted-dim hover:border-primary/40 hover:text-muted",
            className,
          )}
        >
          <Sparkles
            className={cn(
              "size-3.5 transition-all",
              available ? "opacity-100" : "blur-[1.2px] opacity-65",
            )}
          />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {available
          ? open
            ? "Close assistant drawer"
            : "Open assistant"
          : "Assistant add-on not installed — click to install in Data Hub"}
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

  if (!context.open || !installed || slotEntries.length === 0) {
    return null;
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
      aria-label="Assistant drawer"
      className="flex h-full w-full max-w-[360px] shrink-0 flex-col border-l border-border bg-surface max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 md:w-[340px] lg:w-[380px]"
    >
      <AddonSlot
        name="ai.drawer"
        context={enrichedContext as unknown as Record<string, unknown>}
      />
    </aside>
  );
}
