"use client";

import { useEffect } from "react";
import { usePackStore } from "@/stores/usePackStore";

export function useWorkspaceParamSync(workspaceParam: string | null): void {
  const workspaces = usePackStore((state) => state.workspaces);
  const activeWorkspaceId = usePackStore((state) => state.activeWorkspaceId);
  const hydrated = usePackStore((state) => state.hydrated);
  const setActiveWorkspace = usePackStore((state) => state.setActiveWorkspace);

  useEffect(() => {
    if (!workspaceParam || !hydrated) return;
    const direct = workspaces.find((w) => w.id === workspaceParam);
    if (direct) {
      if (direct.id !== activeWorkspaceId) setActiveWorkspace(direct.id);
      return;
    }
    const active = workspaces.find((w) => w.id === activeWorkspaceId);
    if (active && active.subjectId === workspaceParam) return;
    const bySubject = workspaces.find((w) => w.subjectId === workspaceParam);
    if (bySubject) setActiveWorkspace(bySubject.id);
  }, [
    workspaceParam,
    hydrated,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
  ]);
}
