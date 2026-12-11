"use client";

import * as React from "react";
import { useRef } from "react";
import Link from "next/link";
import { ChevronLeft, PanelLeft } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "./ui/sidebar";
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
  collapsed: collapsedProp,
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
  collapsed?: boolean;
  onToggle?: () => void;
  shortLabel: string;
  headerSlot: React.ReactNode;
  groups: WorkspaceNavGroup[];
  settingsHref?: string;
  settingsLabel?: string;
  settingsIcon: React.ComponentType<{ className?: string }>;
  isActive: (matchPath: string) => boolean;
}): React.ReactElement {
  const navRef = useRef<HTMLDivElement | null>(null);
  const { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const isCollapsed = isMobile ? false : (collapsedProp ?? state === "collapsed");
  const handleToggle = onToggle ?? toggleSidebar;

  const handleNavKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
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

  const handleNavigate = (): void => {
    if (isMobile) setOpenMobile(false);
  };

  const settingsActive = isActive(settingsHref);

  return (
    <Sidebar aria-label={ariaLabel} collapsible="icon">
      <SidebarHeader className="h-10 justify-center border-b border-sidebar-border px-1.5 py-0">
        {isCollapsed ? (
          <div className="flex items-center justify-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleToggle}
                  aria-label="Expand sidebar"
                  aria-expanded={false}
                  className="text-muted hover:text-foreground"
                >
                  <PanelLeft className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {shortLabel} · Expand sidebar (Ctrl+B)
              </TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-1">
            {headerSlot}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={handleToggle}
              aria-label="Collapse sidebar"
              aria-expanded
              title="Collapse sidebar (Ctrl+B)"
              className="shrink-0 text-muted-dim hover:text-foreground"
            >
              <ChevronLeft className="size-3.5" />
            </Button>
          </div>
        )}
      </SidebarHeader>

      {isCollapsed ? (
        <div className="flex h-7 shrink-0 items-center justify-center border-b border-sidebar-border font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
          {shortLabel}
        </div>
      ) : null}

      <SidebarContent
        ref={navRef}
        aria-label={navAriaLabel}
        onKeyDown={handleNavKeyDown}
        className="py-1.5"
      >
        {groups.map((group) => (
          <SidebarGroup key={group.label} className="px-1.5 py-1.5">
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const matchPath = item.activeMatch ?? item.href.split("?")[0]!;
                  const active = isActive(matchPath);
                  const Icon = item.icon;
                  const tooltip =
                    item.count !== undefined && item.count > 0
                      ? `${item.label} (${item.count})`
                      : item.label;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        asChild
                        size="sm"
                        isActive={active}
                        tooltip={tooltip}
                        className={cn(
                          "relative text-[12.5px] font-medium",
                          active
                            ? "border-primary/40 bg-accent text-accent-foreground"
                            : "text-sidebar-foreground hover:bg-surface-hover hover:text-foreground",
                        )}
                      >
                        <Link
                          href={item.href}
                          prefetch={false}
                          aria-current={active ? "page" : undefined}
                          aria-label={item.label}
                          onClick={handleNavigate}
                        >
                          <Icon
                            className={cn(
                              "size-3.5 shrink-0",
                              active ? "text-primary" : "text-muted-dim",
                            )}
                          />
                          <span>{item.label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {item.count !== undefined && item.count > 0 ? (
                        <SidebarMenuBadge className="numeric text-[10px] text-muted-dim">
                          {item.count}
                        </SidebarMenuBadge>
                      ) : null}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-1.5">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="sm"
              isActive={settingsActive}
              tooltip={settingsLabel}
              className={cn(
                "text-[12.5px] font-medium",
                settingsActive
                  ? "border-primary/40 bg-accent text-accent-foreground"
                  : "text-sidebar-foreground hover:bg-surface-hover hover:text-foreground",
              )}
            >
              <Link
                href={settingsHref}
                prefetch={false}
                aria-current={settingsActive ? "page" : undefined}
                aria-label={settingsLabel}
                onClick={handleNavigate}
              >
                <SettingsIcon
                  className={cn(
                    "size-3.5 shrink-0",
                    settingsActive ? "text-primary" : "text-muted-dim",
                  )}
                />
                <span>{settingsLabel}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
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
