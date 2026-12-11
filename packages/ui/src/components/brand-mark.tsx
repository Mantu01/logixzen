import * as React from "react";
import { BRAND_LOGO_DATA_URI } from "../assets/brand-logo";
import { cn } from "../lib/utils";

export function BrandMark({
  className,
  size = "sm",
  showName = false,
}: {
  className?: string;
  size?: "sm" | "md";
  showName?: boolean;
}): React.ReactElement {
  const px = size === "sm" ? 22 : 32;

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <img
        src={BRAND_LOGO_DATA_URI}
        alt=""
        width={px}
        height={px}
        aria-hidden="true"
        draggable={false}
        className={cn(
          "shrink-0 select-none object-contain",
          size === "sm" ? "size-[22px]" : "size-8",
        )}
      />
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
