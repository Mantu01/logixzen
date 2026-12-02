"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@logixzen/ui/lib/utils";

export function LoadingSpinner({
  label,
  className,
}: {
  label?: string;
  className?: string;
} = {}): React.ReactElement {
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-2 text-muted-dim",
        className,
      )}
    >
      <Loader2 className="size-4 animate-spin" />
      {label ? (
        <span className="font-mono text-[11px] text-muted-dim">{label}</span>
      ) : null}
    </div>
  );
}
