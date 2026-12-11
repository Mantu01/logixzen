import * as React from "react";
import { Loader2Icon } from "lucide-react";
import { cn } from "../../lib/utils";

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

function LoadingState({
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
      <Spinner />
      {label ? (
        <span className="font-mono text-[11px] text-muted-dim">{label}</span>
      ) : null}
    </div>
  );
}

export { LoadingState, Spinner };
