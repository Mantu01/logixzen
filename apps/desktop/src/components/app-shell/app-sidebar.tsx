"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Layers } from "lucide-react";
import { usePackStore } from "@/stores/usePackStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { DEFAULT_WORKSPACE_ID } from "@/lib/categories";
import {
  getSubjectDefaultHref,
  getSubjectNavGroups,
  SETTINGS_NAV,
} from "@/lib/navigation";
import {
  getSubjectById,
  SUBJECT_REGISTRY,
  type SubjectId,
} from "@/lib/subjects";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import { WorkspaceSidebar } from "@logixzen/ui/components/workspace-shell";

const STORAGE_KEY = "logixzen.sidebar.collapsed";
const COMPACT_BREAKPOINT = 960;

export function AppSidebar(): React.ReactElement {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(
    () =>
      typeof window !== "undefined" &&
      (window.localStorage.getItem(STORAGE_KEY) === "true" ||
        (window.localStorage.getItem(STORAGE_KEY) === null &&
          window.innerWidth < COMPACT_BREAKPOINT)),
  );
  const activeSubjectId = useWorkspaceStore((state) => state.activeSubjectId);
  const setActiveSubject = useWorkspaceStore((state) => state.setActiveSubject);
  const workspaces = usePackStore((state) => state.workspaces);
  const activeWorkspaceId = usePackStore((state) => state.activeWorkspaceId);
  const setActiveWorkspace = usePackStore((state) => state.setActiveWorkspace);
  const questions = usePackStore((state) => state.questions);
  const questionWorkspace = usePackStore((state) => state.questionWorkspace);
  const datasetCount = usePackStore((state) => state.databases.length);
  const notes = usePackStore((state) => state.notes);
  const noteWorkspace = usePackStore((state) => state.noteWorkspace);

  const activeSubject = useMemo(
    () => getSubjectById(activeSubjectId) ?? SUBJECT_REGISTRY[0],
    [activeSubjectId],
  );

  const rawGroups = useMemo(
    () => getSubjectNavGroups(activeSubject.id),
    [activeSubject.id],
  );

  const currentWorkspaceId = useMemo(() => {
    const active = workspaces.find((w) => w.id === activeWorkspaceId);
    if (active && active.subjectId === activeSubject.id) return active.id;
    const match = workspaces.find((w) => w.subjectId === activeSubject.id);
    return match?.id ?? activeWorkspaceId ?? DEFAULT_WORKSPACE_ID;
  }, [workspaces, activeWorkspaceId, activeSubject.id]);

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
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      }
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
    const onResize = (): void => {
      if (
        window.localStorage.getItem(STORAGE_KEY) === null &&
        window.innerWidth < COMPACT_BREAKPOINT
      ) {
        setCollapsed(true);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleSubjectChange = (nextId: string): void => {
    const subject = getSubjectById(nextId);
    if (subject === undefined || subject.state !== "available") return;
    setActiveSubject(subject.id as SubjectId);
    const matchingWorkspace = workspaces.find(
      (w) => w.subjectId === subject.id,
    );
    if (matchingWorkspace !== undefined) {
      setActiveWorkspace(matchingWorkspace.id);
    }
    router.push(getSubjectDefaultHref(subject.id as SubjectId));
  };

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
        const matchPath = item.activeMatch ?? item.href.split("?")[0]!;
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
      navAriaLabel={`${activeSubject.shortLabel} Workspace`}
      collapsed={collapsed}
      onToggle={toggle}
      shortLabel={activeSubject.shortLabel}
      headerSlot={
        <Select value={activeSubject.id} onValueChange={handleSubjectChange}>
          <SelectTrigger
            size="sm"
            aria-label="Workspace selector"
            className="h-7 min-w-0 flex-1 border-sidebar-border bg-surface-alt px-2 text-[11px] font-medium"
          >
            <Layers className="size-3 shrink-0 text-primary" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectGroup>
              {SUBJECT_REGISTRY.map((subject) => (
                <SelectItem
                  key={subject.id}
                  value={subject.id}
                  disabled={subject.state !== "available"}
                  className="text-[11.5px]"
                >
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="truncate">{subject.label}</span>
                    {subject.state !== "available" ? (
                      <span className="font-mono text-[9.5px] uppercase tracking-wider text-muted-dim">
                        Soon
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      }
      groups={groups}
      settingsHref={SETTINGS_NAV.href}
      settingsLabel={SETTINGS_NAV.label}
      settingsIcon={SETTINGS_NAV.icon}
      isActive={isActive}
    />
  );
}
