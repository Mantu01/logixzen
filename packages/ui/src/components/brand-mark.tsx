import * as React from "react";
import { cn } from "../lib/utils";

export function BrandMark({
  className,
  size = "sm",
  showName = true,
}: {
  className?: string;
  size?: "sm" | "md";
  showName?: boolean;
}): React.ReactElement {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center bg-primary text-primary-foreground",
          size === "sm" ? "size-5" : "size-7",
        )}
      >
        <svg
          width={size === "sm" ? 11 : 14}
          height={size === "sm" ? 11 : 14}
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M3 4.5l3 3.5-3 3.5M8.5 11.5H13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </svg>
      </span>
      {showName ? (
        <span
          className={cn(
            "font-semibold tracking-tight text-foreground",
            size === "sm" ? "text-[12.5px]" : "text-[15px]",
          )}
        >
          LogixZen
        </span>
      ) : null}
    </span>
  );
}
