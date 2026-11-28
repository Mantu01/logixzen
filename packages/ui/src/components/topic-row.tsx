"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "../lib/utils";

export function TopicRow({
  href,
  index,
  title,
  description,
  solved,
  total,
  easy = 0,
  medium = 0,
  hard = 0,
}: {
  href: string;
  index: number;
  title: string;
  description?: string;
  solved: number;
  total: number;
  easy?: number;
  medium?: number;
  hard?: number;
}): React.ReactElement {
  const percent = total === 0 ? 0 : Math.round((solved / total) * 100);

  return (
    <Link
      href={href}
      className="group flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover sm:gap-4"
    >
      <span className="numeric w-6 shrink-0 font-mono text-[10px] text-muted-dim">
        {String(index + 1).padStart(2, "0")}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[13px] font-medium capitalize text-foreground">
            {title}
          </span>
        </div>
        {description ? (
          <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-dim">
            {description}
          </p>
        ) : null}
        <div className="numeric mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-dim">
          <span>
            {solved}/{total} solved
          </span>
          {easy > 0 ? <span className="text-success">{easy}E</span> : null}
          {medium > 0 ? <span className="text-warning">{medium}M</span> : null}
          {hard > 0 ? <span className="text-error">{hard}H</span> : null}
        </div>
      </div>
      <div className="flex w-28 shrink-0 items-center gap-2 sm:w-36">
        <div className="h-1.5 flex-1 bg-surface-alt">
          <div
            className={cn(
              "h-full transition-[width] duration-300",
              percent === 100 ? "bg-success" : "bg-primary",
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="numeric w-9 text-right font-mono text-[10.5px] text-muted-dim">
          {percent}%
        </span>
      </div>
      <ChevronRight className="hidden size-4 shrink-0 text-muted-dim opacity-0 transition-opacity group-hover:opacity-100 sm:block" />
    </Link>
  );
}
