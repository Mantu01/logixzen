"use client";

import * as React from "react";
import { useRef } from "react";
import Link from "next/link";
import { ChevronLeft, PanelLeft } from "lucide-react";
import { cn } from "../lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export interface WorkspaceNavItem {
  href: string;
  activeMatch?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
}

export interface WorkspaceNavGroup {
  label: string;
  items: WorkspaceNavItem[];
}

export function WorkspaceSidebar({
  ariaLabel,
  navAriaLabel,
  collapsed,
  onToggle,
  shortLabel,
  headerSlot,
  groups,
  settingsHref = "/settings",
  settingsLabel = "Settings",
  settingsIcon: SettingsIcon,
  isActive,
}: {
  ariaLabel: string;
  navAriaLabel: string;
  collapsed: boolean;
  onToggle: () => void;
  shortLabel: string;
  headerSlot: React.ReactNode;
  groups: WorkspaceNavGroup[];
  settingsHref?: string;
  settingsLabel?: string;
  settingsIcon: React.ComponentType<{ className?: string }>;
  isActive: (matchPath: string) => boolean;
}): React.ReactElement {
  const navRef = useRef<HTMLElement | null>(null);

  const handleNavKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (!navRef.current) return;
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const links = Array.from(
      navRef.current.querySelectorAll<HTMLAnchorElement>("a[href]"),
    );
    if (links.length === 0) return;
    const currentIndex = links.indexOf(
      document.activeElement as HTMLAnchorElement,
    );
    event.preventDefault();
    if (event.key === "Home") {
      links[0]?.focus();
      return;
    }
    if (event.key === "End") {
      links[links.length - 1]?.focus();
      return;
    }
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex === -1
        ? 0
        : (currentIndex + delta + links.length) % links.length;
    links[nextIndex]?.focus();
  };

  return (
    <aside
      aria-label={ariaLabel}
      className={cn(
        "flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-150 ease-out",
        collapsed ? "w-12" : "w-[216px]",
      )}
    >
      <div className="flex h-10 items-center justify-between gap-1 border-b border-sidebar-border px-1.5">
        {collapsed ? null : headerSlot}
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          className={cn(
            "flex h-7 shrink-0 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground",
            collapsed ? "w-full" : "w-7",
          )}
        >
          {collapsed ? (
            <PanelLeft className="size-4" />
          ) : (
            <ChevronLeft className="size-3.5" />
          )}
        </button>
      </div>

      {collapsed ? (
        <div className="flex h-7 items-center justify-center border-b border-sidebar-border font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
          {shortLabel}
        </div>
      ) : null}

      <nav
        ref={navRef}
        aria-label={navAriaLabel}
        onKeyDown={handleNavKeyDown}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1.5 py-2"
      >
        {groups.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            {collapsed ? null : (
              <span className="section-label px-2 pb-1">{group.label}</span>
            )}
            {group.items.map((item) => {
              const matchPath = item.activeMatch ?? item.href.split("?")[0]!;
              const active = isActive(matchPath);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  className={cn(
                    "group relative flex h-7 items-center gap-2 px-2 text-[12.5px] font-medium transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-sidebar-foreground hover:bg-surface-hover hover:text-foreground",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 bg-primary transition-opacity",
                      active ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <Icon
                    className={cn(
                      "size-3.5 shrink-0",
                      active
                        ? "text-primary"
                        : "text-muted-dim group-hover:text-foreground",
                    )}
                  />
                  {collapsed ? null : (
                    <span className="flex flex-1 items-center justify-between gap-2">
                      <span className="truncate">{item.label}</span>
                      {item.count !== undefined && item.count > 0 ? (
                        <span className="numeric text-[10px] text-muted-dim">
                          {item.count}
                        </span>
                      ) : null}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-sidebar-border p-1.5">
        <Link
          href={settingsHref}
          prefetch={false}
          aria-current={isActive(settingsHref) ? "page" : undefined}
          aria-label={settingsLabel}
          className={cn(
            "group relative flex h-7 items-center gap-2 px-2 text-[12.5px] font-medium transition-colors",
            isActive(settingsHref)
              ? "bg-accent text-accent-foreground"
              : "text-sidebar-foreground hover:bg-surface-hover hover:text-foreground",
            collapsed && "justify-center px-0",
          )}
        >
          <SettingsIcon
            className={cn(
              "size-3.5 shrink-0",
              isActive(settingsHref)
                ? "text-primary"
                : "text-muted-dim group-hover:text-foreground",
            )}
          />
          {collapsed ? null : <span>{settingsLabel}</span>}
        </Link>
      </div>
    </aside>
  );
}

export function WorkspaceStatusBar({
  statusDotClass,
  engineName,
  dialectLabel,
  engineTooltip,
  datasetLabel,
  datasetTooltip,
  tableCount,
  leftExtras,
  versionLabel,
  versionTooltip,
}: {
  statusDotClass: string;
  engineName: string;
  dialectLabel?: string;
  engineTooltip: string;
  datasetLabel: string;
  datasetTooltip: string;
  tableCount: number;
  leftExtras?: React.ReactNode;
  versionLabel: string;
  versionTooltip: string;
}): React.ReactElement {
  return (
    <footer className="flex h-6 shrink-0 items-center justify-between gap-4 border-t border-border bg-titlebar px-3 font-mono text-[10.5px] text-muted-dim">
      <div className="flex min-w-0 items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn("size-1.5 shrink-0", statusDotClass)}
                aria-hidden="true"
              />
              <span className="truncate font-sans font-medium text-foreground">
                {engineName}
              </span>
              {dialectLabel ? (
                <span className="uppercase tracking-wide">{dialectLabel}</span>
              ) : null}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{engineTooltip}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <span className="truncate border-l border-border pl-3 text-muted">
              {datasetLabel}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{datasetTooltip}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <span className="numeric shrink-0">{tableCount} tables</span>
          </TooltipTrigger>
          <TooltipContent side="top">
            Tables detected in active database
          </TooltipContent>
        </Tooltip>

        {leftExtras}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="numeric">{versionLabel}</span>
          </TooltipTrigger>
          <TooltipContent side="top">{versionTooltip}</TooltipContent>
        </Tooltip>
      </div>
    </footer>
  );
}
