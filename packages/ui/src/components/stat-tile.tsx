"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export function StatTile({
  label,
  value,
  hint,
  icon,
  accent = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  accent?: boolean;
}): React.ReactElement {
  return (
    <div
      className={cn(
        "relative border bg-surface px-4 py-3",
        accent ? "border-primary/40" : "border-border",
      )}
    >
      {accent ? (
        <span
          className="absolute left-0 top-0 h-full w-[2px] bg-primary"
          aria-hidden="true"
        />
      ) : null}
      <div className="flex items-center gap-1.5 text-muted-dim">
        {icon}
        <span className="section-label">{label}</span>
      </div>
      <div className="numeric mt-1.5 text-2xl font-semibold leading-none text-foreground">
        {value}
      </div>
      {hint ? (
        <div className="mt-1.5 text-[10px] text-muted-dim">{hint}</div>
      ) : null}
    </div>
  );
}
