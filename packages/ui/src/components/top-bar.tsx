"use client";

import * as React from "react";
import Link from "next/link";
import { IndianRupee, Settings } from "lucide-react";
import { BrandMark } from "./brand-mark";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./ui/tooltip";
import { cn } from "../lib/utils";

export const DONATE_URL = "https://razorpay.me/@mantukumar9570";

export function openDonateUrl(): void {
  if (typeof window === "undefined") return;
  window.open(DONATE_URL, "_blank", "noopener,noreferrer");
}

interface AppTopBarProps {
  homeHref: string;
  settingsHref?: string;
  showSettings?: boolean;
  environmentLabel?: string;
  environmentTone?: "success" | "warning" | "primary";
  leftSlot?: React.ReactNode;
  actionsSlot?: React.ReactNode;
  windowSlot?: React.ReactNode;
  onDoubleClick?: () => void;
  draggable?: boolean;
  className?: string;
}

export function AppTopBar({
  homeHref,
  settingsHref = "/settings",
  showSettings = true,
  environmentLabel,
  environmentTone = "warning",
  leftSlot,
  actionsSlot,
  windowSlot,
  onDoubleClick,
  draggable = false,
  className,
}: AppTopBarProps): React.ReactElement {
  return (
    <header
      className={cn(
        "flex h-9 shrink-0 select-none items-center justify-between border-b border-border bg-titlebar pr-0",
        draggable && "app-drag",
        className,
      )}
      onDoubleClick={onDoubleClick}
    >
      <div className="flex min-w-0 items-center gap-2 pl-2.5 sm:pl-3">
        {leftSlot ? <div className="app-no-drag flex items-center">{leftSlot}</div> : null}
        <Link
          href={homeHref}
          className="app-no-drag flex items-center p-0.5 outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-label="LogixZen workspace"
          title="LogixZen"
        >
          <BrandMark showName={false} />
        </Link>
      </div>

      <div className="app-no-drag flex h-full items-center">
        {environmentLabel ? (
          <div className="mr-2 hidden items-center gap-1.5 text-[10.5px] text-muted-dim sm:flex">
            <span
              className={cn(
                "size-1.5",
                environmentTone === "success"
                  ? "bg-success"
                  : environmentTone === "primary"
                    ? "bg-primary"
                    : "bg-warning",
              )}
            />
            {environmentLabel}
          </div>
        ) : null}

        {actionsSlot}

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Support LogixZen"
              onClick={openDonateUrl}
              className="flex h-full w-9 items-center justify-center text-muted transition-colors hover:bg-surface-hover hover:text-primary"
            >
              <IndianRupee className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Support LogixZen</TooltipContent>
        </Tooltip>

        {showSettings ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                href={settingsHref}
                aria-label="Settings"
                className="flex h-full w-9 items-center justify-center text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
              >
                <Settings className="size-3.5" />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="bottom">Settings</TooltipContent>
          </Tooltip>
        ) : null}

        {windowSlot ?? <div className="h-full w-1.5" />}
      </div>
    </header>
  );
}
