"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Terminal } from "lucide-react";
import { readUiPref, UI_PREF_EVENT, writeUiPref } from "@/lib/native-storage";
import { usePackStore } from "@/stores/usePackStore";
import { DEFAULT_WORKSPACE_ID } from "@/lib/categories";
import { getSqlNavGroups, SETTINGS_NAV } from "@/lib/navigation";
import { activeSubject } from "@/lib/subjects";
import { WorkspaceSidebar } from "@logixzen/ui/components/workspace-shell";

const STORAGE_KEY = "logixzen.sidebar.collapsed";
const COMPACT_BREAKPOINT = 960;

export function AppSidebar(): React.ReactElement {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const workspaces = usePackStore((state) => state.workspaces);
  const activeWorkspaceId = usePackStore((state) => state.activeWorkspaceId);
  const questions = usePackStore((state) => state.questions);
  const questionWorkspace = usePackStore((state) => state.questionWorkspace);
  const datasetCount = usePackStore((state) => state.databases.length);
  const notes = usePackStore((state) => state.notes);
  const noteWorkspace = usePackStore((state) => state.noteWorkspace);

  const rawGroups = useMemo(() => getSqlNavGroups(), []);

  const currentWorkspaceId = useMemo(() => {
    const active = workspaces.find((w) => w.id === activeWorkspaceId);
    if (active) return active.id;
    return workspaces[0]?.id ?? DEFAULT_WORKSPACE_ID;
  }, [workspaces, activeWorkspaceId]);

  const questionCount = questions.filter(
    (q) =>
      (questionWorkspace[q.id] ?? DEFAULT_WORKSPACE_ID) === currentWorkspaceId,
  ).length;
  const noteCount = notes.filter(
    (n) => (noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) === currentWorkspaceId,
  ).length;

  const toggle = useCallback((): void => {
    setCollapsed((previous) => {
      const next = !previous;
      writeUiPref(STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === "\\") {
        event.preventDefault();
        toggle();
        return;
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  useEffect(() => {
    const sync = (): void => {
      const stored = readUiPref(STORAGE_KEY);
      if (stored !== null) {
        setCollapsed(stored === "true");
        return;
      }
      setCollapsed(window.innerWidth < COMPACT_BREAKPOINT);
    };
    const onPref = (event: Event): void => {
      const custom = event as CustomEvent<string>;
      if (custom.detail === "*" || custom.detail === STORAGE_KEY) sync();
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener(UI_PREF_EVENT, onPref);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener(UI_PREF_EVENT, onPref);
    };
  }, []);

  const isActive = (matchPath: string): boolean =>
    pathname === matchPath || pathname.startsWith(`${matchPath}/`);

  const groups = useMemo(() => {
    const countFor = (matchPath: string): number | undefined => {
      if (matchPath === "/learn") return questionCount;
      if (matchPath === "/schema") return datasetCount;
      if (matchPath === "/notes") return noteCount;
      return undefined;
    };
    return rawGroups.map((group) => ({
      label: group.label,
      items: group.items.map((item) => {
        const matchPath = item.activeMatch ?? item.href;
        return {
          href: item.href,
          activeMatch: item.activeMatch,
          label: item.label,
          icon: item.icon,
          count: countFor(matchPath),
        };
      }),
    }));
  }, [rawGroups, questionCount, datasetCount, noteCount]);

  return (
    <WorkspaceSidebar
      ariaLabel={`${activeSubject.shortLabel} workspace sidebar`}
      navAriaLabel={activeSubject.label}
      collapsed={collapsed}
      onToggle={toggle}
      shortLabel={activeSubject.shortLabel}
      headerSlot={
        <div className="flex h-7 min-w-0 flex-1 items-center gap-2 border border-sidebar-border bg-surface-alt px-2 text-[11px] font-medium text-foreground">
          <Terminal className="size-3 shrink-0 text-primary" />
          <span className="truncate">{activeSubject.label}</span>
        </div>
      }
      groups={groups}
      settingsHref={SETTINGS_NAV.href}
      settingsLabel={SETTINGS_NAV.label}
      settingsIcon={SETTINGS_NAV.icon}
      isActive={isActive}
    />
  );
}
