"use client";

import { useEffect, useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { SqlResult } from "@/shared/desktop-api";
import { stripLeadingComments } from "@/shared/sql";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";

function cleanTabPreview(sql: string | undefined, index: number): string {
  if (!sql) return `Statement ${index + 1}`;
  const stripped = stripLeadingComments(sql).replace(/\s+/g, " ").trim();
  const text = stripped.length > 0 ? stripped : sql.replace(/\s+/g, " ").trim();
  return text.length > 28 ? `${text.slice(0, 28)}…` : text;
}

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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const activeTab = tabRefs.current[index];
    if (activeTab) {
      activeTab.scrollIntoView({
        behavior: "auto",
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [index, results.length]);

  const errorIndices = useMemo(
    () =>
      results.reduce<number[]>((acc, item, idx) => {
        if (item.error !== undefined) acc.push(idx);
        return acc;
      }, []),
    [results],
  );

  const jumpNextError = (): void => {
    if (errorIndices.length === 0) return;
    const nextAfter = errorIndices.find((idx) => idx > index);
    onSelect(nextAfter ?? errorIndices[0]!);
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>): void => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  };

  return (
    <div className="flex h-8 w-full min-w-0 shrink-0 items-stretch border-b border-border bg-surface-alt">
      <div
        ref={scrollRef}
        role="tablist"
        aria-label="Query results"
        onWheel={handleWheel}
        className="scrollbar-thin flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {results.map((result, i) => {
          const fullSql = queries[i] ?? `Statement ${i + 1}`;
          const preview = cleanTabPreview(queries[i], i);
          const duration =
            result.executionTimeMs !== undefined
              ? `${Math.round(result.executionTimeMs)}ms`
              : null;
          const active = i === index;
          const isError = result.error !== undefined;
          const hasRows = !isError && (result.isSelect || result.columns.length > 0);
          return (
            <Tooltip key={i}>
              <TooltipTrigger asChild>
                <button
                  ref={(node) => {
                    tabRefs.current[i] = node;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelect(i)}
                  className={cn(
                    "flex max-w-60 shrink-0 items-center gap-1.5 border-r border-border px-2.5 text-[11px] transition-colors",
                    active
                      ? "border-b-2 border-b-primary bg-surface font-medium text-foreground"
                      : "text-muted-dim hover:bg-surface-hover/60 hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      active ? "text-primary" : "text-muted-dim",
                    )}
                  >
                    #{i + 1}
                  </span>
                  <span className="truncate font-mono">{preview}</span>
                  {isError ? (
                    <span className="shrink-0 font-mono text-[9.5px] font-semibold uppercase text-destructive">
                      ERR
                    </span>
                  ) : hasRows ? (
                    <span className="numeric shrink-0 font-mono text-[10px] text-muted-dim">
                      {result.rows.length}r
                    </span>
                  ) : (
                    <span className="numeric shrink-0 font-mono text-[10px] text-success">
                      {result.rowsAffected > 0 ? `${result.rowsAffected}w` : "OK"}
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
                {fullSql}
                {result.error
                  ? ` — Error: ${result.error}`
                  : result.message
                    ? ` — ${result.message}`
                    : ""}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-1 border-l border-border bg-surface-alt px-2">
        {errorIndices.length > 0 ? (
          <button
            type="button"
            onClick={jumpNextError}
            className="border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 font-mono text-[9.5px] text-destructive transition-colors hover:bg-destructive/20"
          >
            {errorIndices.length} err
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Previous statement result"
          disabled={index <= 0}
          onClick={() => onSelect(Math.max(0, index - 1))}
          className="flex size-5 items-center justify-center text-muted-dim transition-colors hover:text-foreground disabled:opacity-35"
        >
          <ChevronLeft className="size-3.5" />
        </button>
        <span className="min-w-9 text-center font-mono text-[10px] tabular-nums text-muted">
          {index + 1}/{results.length}
        </span>
        <button
          type="button"
          aria-label="Next statement result"
          disabled={index >= results.length - 1}
          onClick={() => onSelect(Math.min(results.length - 1, index + 1))}
          className="flex size-5 items-center justify-center text-muted-dim transition-colors hover:text-foreground disabled:opacity-35"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
