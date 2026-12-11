"use client";

import * as React from "react";
import { cn } from "../lib/utils";

type StatTileTone = "default" | "accent" | "error" | "warning" | "success";

const TONE_BORDER: Record<StatTileTone, string> = {
  default: "border-border",
  accent: "border-primary/40",
  error: "border-error/45",
  warning: "border-warning/45",
  success: "border-success/45",
};

const TONE_BAR: Record<StatTileTone, string> = {
  default: "",
  accent: "bg-primary",
  error: "bg-error",
  warning: "bg-warning",
  success: "bg-success",
};

const TONE_VALUE: Record<StatTileTone, string> = {
  default: "text-foreground",
  accent: "text-foreground",
  error: "text-error",
  warning: "text-warning",
  success: "text-success",
};

export function StatTile({
  label,
  value,
  hint,
  icon,
  accent = false,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  accent?: boolean;
  tone?: StatTileTone;
}): React.ReactElement {
  const resolvedTone: StatTileTone = tone ?? (accent ? "accent" : "default");

  return (
    <div
      className={cn(
        "relative border bg-surface px-4 py-3",
        TONE_BORDER[resolvedTone],
      )}
    >
      {resolvedTone !== "default" ? (
        <span
          className={cn(
            "absolute left-0 top-0 h-full w-[2px]",
            TONE_BAR[resolvedTone],
          )}
          aria-hidden="true"
        />
      ) : null}
      <div className="flex items-center gap-1.5 text-muted-dim">
        {icon}
        <span className="section-label">{label}</span>
      </div>
      <div
        className={cn(
          "numeric mt-1.5 text-2xl font-semibold leading-none",
          TONE_VALUE[resolvedTone],
        )}
      >
        {value}
      </div>
      {hint ? (
        <div className="mt-1.5 text-[10px] text-muted-dim">{hint}</div>
      ) : null}
    </div>
  );
}
