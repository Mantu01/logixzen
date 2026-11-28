"use client";

import type { SqlResult } from "@/shared/desktop-api";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";

export function ResultTabs({
  results,
  queries,
  index,
  onSelect,
}: {
  results: SqlResult[];
  queries: string[];
  index: number;
  onSelect: (index: number) => void;
}): React.ReactElement {
  return (
    <div className="flex h-7 shrink-0 items-stretch overflow-x-auto border-b border-border bg-surface-alt">
      {results.map((result, i) => {
        const previewText = queries[i] ?? `Statement ${i + 1}`;
        const shortPreview =
          previewText.length > 32
            ? `${previewText.slice(0, 32)}…`
            : previewText;
        const duration =
          result.executionTimeMs !== undefined
            ? `${Math.round(result.executionTimeMs)}ms`
            : null;
        return (
          <Tooltip key={i}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onSelect(i)}
                className={cn(
                  "flex max-w-64 shrink-0 items-center gap-1.5 border-r border-border px-2.5 text-[10.5px] transition-colors",
                  i === index
                    ? "bg-surface text-foreground"
                    : "text-muted-dim hover:text-foreground",
                )}
              >
                <span className="font-mono text-muted-dim">#{i + 1}</span>
                <span className="truncate font-mono">{shortPreview}</span>
                {result.error !== undefined ? (
                  <span className="size-1.5 shrink-0 bg-destructive" />
                ) : result.isSelect ? (
                  <span className="numeric shrink-0 text-muted-dim">
                    {result.rows.length}r
                  </span>
                ) : (
                  <span className="numeric shrink-0 text-muted-dim">
                    {result.rowsAffected}w
                  </span>
                )}
                {duration ? (
                  <span className="numeric shrink-0 font-mono text-[9.5px] text-muted-dim">
                    {duration}
                  </span>
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm font-mono text-[10.5px]">
              {previewText}
              {result.error ? ` — Error: ${result.error}` : ""}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
