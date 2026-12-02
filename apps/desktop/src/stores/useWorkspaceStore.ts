"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nativeStorage } from "@/lib/native-storage";
import { getSubjectById, type SubjectId } from "@/lib/subjects";

interface WorkspaceStoreState {
  activeSubjectId: SubjectId;
  setActiveSubject: (subjectId: SubjectId) => void;
}

export const useWorkspaceStore = create<WorkspaceStoreState>()(
  persist(
    (set) => ({
      activeSubjectId: "sql",
      setActiveSubject: (subjectId) => {
        const subject = getSubjectById(subjectId);
        if (subject === undefined || subject.state !== "available") return;
        set({ activeSubjectId: subjectId });
      },
    }),
    {
      name: "logixzen.workspace",
      storage: createJSONStorage(() => nativeStorage),
      partialize: (state) => ({ activeSubjectId: state.activeSubjectId }),
    },
  ),
);
