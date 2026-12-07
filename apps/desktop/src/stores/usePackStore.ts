"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nativeStorage } from "@/lib/native-storage";
import { OFFICIAL_RESOURCES } from "@/lib/packs/official";
import {
  coerceQuestionDescription,
  coerceQuestionExplanation,
  mergeById,
  parsePackFile,
} from "@/lib/packs/packs";
import type {
  BundlePack,
  DatabasePack,
  Dataset,
  Note,
  NotesPack,
  PackFile,
  PackIssue,
  PackKind,
  PackSummary,
  Question,
  QuestionsPack,
  Topic,
} from "@/lib/packs/types";
import {
  DEFAULT_WORKSPACE,
  DEFAULT_WORKSPACE_ID,
  ZERO_COUNTS,
  categorySlug,
  sortedCategories,
  type InstallCounts,
  type QuestionCategory,
  type Workspace,
} from "@/lib/categories";

export interface InstallOutcome {
  ok: boolean;
  issues: PackIssue[];
  counts: InstallCounts;
}

interface ContentBundle {
  databases?: Dataset[];
  questions?: Question[];
  topics?: Topic[];
  notes?: Note[];
}

type PersistedKey =
  | "workspaces"
  | "activeWorkspaceId"
  | "databases"
  | "questions"
  | "topics"
  | "notes"
  | "noteCategories"
  | "questionWorkspace"
  | "noteWorkspace"
  | "installedResources";

interface PackState {
  hydrated: boolean;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  databases: Dataset[];
  questions: Question[];
  topics: Topic[];
  notes: Note[];
  noteCategories: QuestionCategory[];
  questionWorkspace: Record<string, string>;
  noteWorkspace: Record<string, string>;
  installedResources: string[];

  importFile: (text: string) => InstallOutcome;
  installContent: (content: ContentBundle) => InstallOutcome;
  addDataset: (dataset: Dataset) => void;
  removeDataset: (datasetId: string) => void;
  removeDatasetsForEngine: (engineId: string) => void;
  syncEngineDatasets: (added: Dataset[], removedIds: string[]) => void;
  markResourceInstalled: (resourceId: string) => void;
  setActiveWorkspace: (workspaceId: string) => void;

  addQuestion: (question: Question, workspaceId?: string) => void;
  removeQuestion: (questionId: string) => void;

  createNoteCategory: (name: string, workspaceId?: string) => string | null;
  renameNoteCategory: (
    oldName: string,
    newName: string,
    workspaceId?: string,
  ) => void;
  reorderNoteCategory: (categoryId: string, direction: "up" | "down") => void;
  removeNoteCategory: (name: string, workspaceId?: string) => void;
  setNoteCategory: (noteId: string, category: string) => void;
  addNote: (note: Note, workspaceId?: string) => void;
  updateNote: (note: Note) => void;
  removeNote: (noteId: string) => void;
  resetAll: () => void;
}

const EMPTY: Pick<PackState, PersistedKey> = {
  workspaces: [DEFAULT_WORKSPACE],
  activeWorkspaceId: DEFAULT_WORKSPACE_ID,
  databases: [],
  questions: [],
  topics: [],
  notes: [],
  noteCategories: [],
  questionWorkspace: {},
  noteWorkspace: {},
  installedResources: [],
};

function moveItemOrder(
  items: QuestionCategory[],
  categoryId: string,
  direction: "up" | "down",
): QuestionCategory[] {
  const ordered = sortedCategories(items);
  const index = ordered.findIndex((item) => item.id === categoryId);
  if (index === -1) return items;
  const swapIndex = direction === "up" ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= ordered.length) return items;
  const target = ordered[index]!;
  ordered[index] = ordered[swapIndex]!;
  ordered[swapIndex] = target;
  return ordered.map((item, idx) => ({ ...item, order: idx }));
}

function ensureNoteCategories(
  existing: QuestionCategory[],
  names: Iterable<string>,
  workspaceId: string,
): { categories: QuestionCategory[]; lastId: string | null } {
  const next = [...existing];
  const existingIds = new Set(next.map((c) => c.id));
  const seenNames = new Set(
    next
      .filter((c) => (c.workspaceId ?? DEFAULT_WORKSPACE_ID) === workspaceId)
      .map((c) => c.name.toLowerCase()),
  );
  let lastId: string | null = null;

  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seenNames.has(lower)) {
      lastId =
        next.find(
          (c) =>
            (c.workspaceId ?? DEFAULT_WORKSPACE_ID) === workspaceId &&
            c.name.toLowerCase() === lower,
        )?.id ?? lastId;
      continue;
    }
    seenNames.add(lower);
    const baseId = `${workspaceId}-${categorySlug(trimmed)}`;
    let id = baseId;
    let suffix = 2;
    while (existingIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    existingIds.add(id);
    next.push({
      id,
      name: trimmed,
      order: next.length,
      workspaceId,
    });
    lastId = id;
  }

  return { categories: next, lastId };
}

export const usePackStore = create<PackState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      ...EMPTY,

      importFile: (text) => {
        const detected = parsePackFile(text);
        if (!detected.result.ok || detected.result.data === null) {
          return {
            ok: false,
            issues: detected.result.issues,
            counts: ZERO_COUNTS,
          };
        }
        return get().installContent(bundleOf(detected.kind, detected.result.data));
      },

      installContent: (content) => {
        const state = get();
        const issues = validateBundle(content);
        if (issues.length > 0) {
          return { ok: false, issues, counts: ZERO_COUNTS };
        }
        const activeWorkspaceId = state.activeWorkspaceId || DEFAULT_WORKSPACE_ID;
        const questions = content.questions ?? [];
        const notes = content.notes ?? [];
        const topics = deriveTopics(
          content.topics ? mergeById(state.topics, content.topics) : state.topics,
          questions,
        );
        const nextQuestionWorkspace = { ...state.questionWorkspace };
        for (const q of questions) {
          if (!nextQuestionWorkspace[q.id]) {
            nextQuestionWorkspace[q.id] = activeWorkspaceId;
          }
        }
        const nextNoteWorkspace = { ...state.noteWorkspace };
        for (const n of notes) {
          if (!nextNoteWorkspace[n.id]) {
            nextNoteWorkspace[n.id] = activeWorkspaceId;
          }
        }
        const { categories } = ensureNoteCategories(
          state.noteCategories,
          notes.map((n) => n.category),
          activeWorkspaceId,
        );

        const nextDatabases = content.databases
          ? mergeById(state.databases, content.databases)
          : state.databases;
        const nextQuestions = questions.length
          ? mergeById(state.questions, questions)
          : state.questions;
        const nextNotes = notes.length ? mergeById(state.notes, notes) : state.notes;

        set({
          databases: nextDatabases,
          questions: nextQuestions,
          topics,
          notes: nextNotes,
          noteCategories: categories,
          questionWorkspace: nextQuestionWorkspace,
          noteWorkspace: nextNoteWorkspace,
          installedResources: reconcileInstalledResources({
            installedResources: state.installedResources,
            databases: nextDatabases,
            questions: nextQuestions,
            notes: nextNotes,
          }),
        });
        return { ok: true, issues: [], counts: countsOf(content) };
      },

      addDataset: (dataset) =>
        set((state) => ({ databases: mergeById(state.databases, [dataset]) })),

      removeDataset: (datasetId) =>
        set((state) => {
          const databases = state.databases.filter((item) => item.id !== datasetId);
          return {
            databases,
            installedResources: reconcileInstalledResources({
              installedResources: state.installedResources,
              databases,
              questions: state.questions,
              notes: state.notes,
            }),
          };
        }),

      removeDatasetsForEngine: (engineId) =>
        set((state) => {
          const databases = state.databases.filter(
            (item) => item.engineId !== engineId,
          );
          return {
            databases,
            installedResources: reconcileInstalledResources({
              installedResources: state.installedResources,
              databases,
              questions: state.questions,
              notes: state.notes,
            }),
          };
        }),

      syncEngineDatasets: (added, removedIds) =>
        set((state) => {
          if (added.length === 0 && removedIds.length === 0) return state;
          const removed = removedIds.length > 0 ? new Set(removedIds) : null;
          const filtered = removed
            ? state.databases.filter((item) => !removed.has(item.id))
            : state.databases;
          const databases = added.length > 0 ? mergeById(filtered, added) : filtered;
          return {
            databases,
            installedResources: reconcileInstalledResources({
              installedResources: state.installedResources,
              databases,
              questions: state.questions,
              notes: state.notes,
            }),
          };
        }),

      markResourceInstalled: (resourceId) =>
        set((state) => {
          const added = state.installedResources.includes(resourceId)
            ? state.installedResources
            : [...state.installedResources, resourceId];
          return {
            installedResources: reconcileInstalledResources({
              installedResources: added,
              databases: state.databases,
              questions: state.questions,
              notes: state.notes,
            }),
          };
        }),

      setActiveWorkspace: (workspaceId) =>
        set((state) =>
          state.workspaces.some((w) => w.id === workspaceId)
            ? { activeWorkspaceId: workspaceId }
            : state,
        ),

      addQuestion: (question, workspaceId) =>
        set((state) => {
          const targetWorkspace =
            workspaceId ?? (state.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
          return {
            questions: mergeById(state.questions, [question]),
            questionWorkspace: {
              ...state.questionWorkspace,
              [question.id]: targetWorkspace,
            },
          };
        }),

      removeQuestion: (questionId) =>
        set((state) => {
          const nextWorkspaces = { ...state.questionWorkspace };
          delete nextWorkspaces[questionId];
          const questions = state.questions.filter((item) => item.id !== questionId);
          return {
            questions,
            questionWorkspace: nextWorkspaces,
            installedResources: reconcileInstalledResources({
              installedResources: state.installedResources,
              databases: state.databases,
              questions,
              notes: state.notes,
            }),
          };
        }),

      createNoteCategory: (name, workspaceId) => {
        const trimmed = name.trim();
        if (trimmed.length === 0) return null;
        const targetWorkspaceId =
          workspaceId ?? (get().activeWorkspaceId || DEFAULT_WORKSPACE_ID);
        const { categories, lastId } = ensureNoteCategories(
          get().noteCategories,
          [trimmed],
          targetWorkspaceId,
        );
        if (categories.length !== get().noteCategories.length) {
          set({ noteCategories: categories });
        }
        return lastId;
      },

      renameNoteCategory: (oldName, newName, workspaceId) =>
        set((state) => {
          const trimmed = newName.trim();
          if (!trimmed) return state;
          const targetWorkspaceId =
            workspaceId ?? (state.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
          return {
            noteCategories: state.noteCategories.map((c) =>
              (c.workspaceId ?? DEFAULT_WORKSPACE_ID) === targetWorkspaceId &&
              c.name === oldName
                ? { ...c, name: trimmed }
                : c,
            ),
            notes: state.notes.map((n) =>
              (state.noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) ===
                targetWorkspaceId && n.category === oldName
                ? { ...n, category: trimmed }
                : n,
            ),
          };
        }),

      reorderNoteCategory: (categoryId, direction) =>
        set((state) => ({
          noteCategories: moveItemOrder(
            state.noteCategories,
            categoryId,
            direction,
          ),
        })),

      removeNoteCategory: (name, workspaceId) =>
        set((state) => {
          const targetWorkspaceId =
            workspaceId ?? (state.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
          return {
            noteCategories: state.noteCategories.filter(
              (c) =>
                !(
                  (c.workspaceId ?? DEFAULT_WORKSPACE_ID) === targetWorkspaceId &&
                  c.name === name
                ),
            ),
            notes: state.notes.map((n) =>
              (state.noteWorkspace[n.id] ?? DEFAULT_WORKSPACE_ID) ===
                targetWorkspaceId && n.category === name
                ? { ...n, category: "General" }
                : n,
            ),
          };
        }),

      setNoteCategory: (noteId, category) =>
        set((state) => {
          const trimmed = category.trim() || "General";
          const targetWorkspace =
            state.noteWorkspace[noteId] ??
            (state.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
          const { categories } = ensureNoteCategories(
            state.noteCategories,
            [trimmed],
            targetWorkspace,
          );
          return {
            notes: state.notes.map((note) =>
              note.id === noteId ? { ...note, category: trimmed } : note,
            ),
            noteCategories: categories,
          };
        }),

      addNote: (note, workspaceId) =>
        set((state) => {
          const targetWorkspace =
            workspaceId ?? (state.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
          const trimmedCat = note.category.trim() || "General";
          const { categories } = ensureNoteCategories(
            state.noteCategories,
            [trimmedCat],
            targetWorkspace,
          );
          return {
            notes: mergeById(state.notes, [{ ...note, category: trimmedCat }]),
            noteCategories: categories,
            noteWorkspace: {
              ...state.noteWorkspace,
              [note.id]: targetWorkspace,
            },
          };
        }),

      updateNote: (note) =>
        set((state) => ({
          notes: state.notes.map((existing) =>
            existing.id === note.id ? note : existing,
          ),
        })),

      removeNote: (noteId) =>
        set((state) => {
          const nextWorkspaces = { ...state.noteWorkspace };
          delete nextWorkspaces[noteId];
          const notes = state.notes.filter((item) => item.id !== noteId);
          return {
            notes,
            noteWorkspace: nextWorkspaces,
            installedResources: reconcileInstalledResources({
              installedResources: state.installedResources,
              databases: state.databases,
              questions: state.questions,
              notes,
            }),
          };
        }),

      resetAll: () => set({ ...EMPTY }),
    }),
    {
      name: "logixzen-packs",
      version: 3,
      migrate: (persisted) => {
        if (!persisted || typeof persisted !== "object") {
          return { ...EMPTY };
        }
        const record = persisted as Record<string, unknown>;
        const workspaces =
          Array.isArray(record.workspaces) && record.workspaces.length > 0
            ? (record.workspaces as Workspace[])
            : [DEFAULT_WORKSPACE];
        const activeWorkspaceId =
          typeof record.activeWorkspaceId === "string" &&
          record.activeWorkspaceId.length > 0
            ? record.activeWorkspaceId
            : DEFAULT_WORKSPACE_ID;
        const rawNotes = Array.isArray(record.notes)
          ? (record.notes as Array<Note & { tags?: unknown }>).map(
              ({ id, title, category, content }) => ({
                id,
                title,
                category,
                content,
              }),
            )
          : [];
        const rawQuestions = Array.isArray(record.questions)
          ? (record.questions as Array<Question & { tags?: unknown }>).map(
              (item) => {
                const copy = { ...item };
                delete copy.tags;
                copy.description = coerceQuestionDescription(copy.description);
                copy.explanation = coerceQuestionExplanation(
                  copy.explanation,
                  typeof copy.title === "string" ? copy.title : undefined,
                );
                return copy as Question;
              },
            )
          : [];
        const existingNoteCats = Array.isArray(record.noteCategories)
          ? (record.noteCategories as QuestionCategory[])
          : [];
        const { categories } = ensureNoteCategories(
          existingNoteCats,
          rawNotes.map((n) => n.category ?? ""),
          DEFAULT_WORKSPACE_ID,
        );
        const cleanRecord = { ...record };
        delete cleanRecord.categories;
        delete cleanRecord.questionCategory;
        return {
          ...EMPTY,
          ...cleanRecord,
          notes: rawNotes,
          questions: rawQuestions,
          workspaces,
          activeWorkspaceId,
          noteCategories: categories,
          installedResources: reconcileInstalledResources({
            installedResources: Array.isArray(record.installedResources)
              ? (record.installedResources as string[])
              : [],
            databases: Array.isArray(cleanRecord.databases)
              ? (cleanRecord.databases as Dataset[])
              : [],
            questions: rawQuestions,
            notes: rawNotes,
          }),
        };
      },
      storage: createJSONStorage(() => nativeStorage),
      partialize: (state) => ({
        workspaces: state.workspaces,
        activeWorkspaceId: state.activeWorkspaceId,
        databases: state.databases,
        questions: state.questions,
        topics: state.topics,
        notes: state.notes,
        noteCategories: state.noteCategories,
        questionWorkspace: state.questionWorkspace,
        noteWorkspace: state.noteWorkspace,
        installedResources: state.installedResources,
      }),
      onRehydrateStorage: () => () => {
        usePackStore.setState({ hydrated: true });
      },
    },
  ),
);

export function summarizePacks(state: {
  databases: Dataset[];
  questions: Question[];
  topics: Topic[];
  notes: Note[];
}): PackSummary {
  return {
    databases: state.databases.length,
    questions: state.questions.length,
    topics:
      state.topics.length > 0
        ? state.topics.length
        : new Set(state.questions.map((question) => question.topicId)).size,
    notes: state.notes.length,
  };
}

function bundleOf(kind: PackKind, data: PackFile): ContentBundle {
  if (kind === "databases") {
    return { databases: (data as DatabasePack).datasets };
  }
  if (kind === "questions") {
    const pack = data as QuestionsPack;
    return { questions: pack.questions, topics: pack.topics ?? [] };
  }
  if (kind === "bundle") {
    const pack = data as BundlePack;
    return {
      databases: pack.datasets,
      questions: pack.questions,
      topics: pack.topics ?? [],
      notes: pack.notes,
    };
  }
  return { notes: (data as NotesPack).notes };
}

function countsOf(content: ContentBundle): InstallCounts {
  return {
    databases: content.databases?.length ?? 0,
    questions: content.questions?.length ?? 0,
    notes: content.notes?.length ?? 0,
  };
}

function validateBundle(content: ContentBundle): PackIssue[] {
  const issues: PackIssue[] = [];
  for (const key of ["databases", "questions", "notes"] as const) {
    if (content[key]?.length === 0) {
      issues.push({ path: key, message: `No ${key} found in this file` });
    }
  }
  return issues;
}

function formatTopicTitle(id: string): string {
  return id
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function deriveTopics(existing: Topic[], questions: Question[]): Topic[] {
  const known = new Set(existing.map((topic) => topic.id));
  const missing = Array.from(
    new Set(questions.map((question) => question.topicId)),
  ).filter((id) => !known.has(id));
  if (missing.length === 0) return existing;
  return [
    ...existing,
    ...missing.map((id, index) => ({
      id,
      title: formatTopicTitle(id) || id,
      order: existing.length + index + 1,
    })),
  ];
}

function reconcileInstalledResources(state: {
  installedResources: string[];
  databases: Dataset[];
  questions: Question[];
  notes: Note[];
}): string[] {
  const presentTopics = new Set(state.questions.map((q) => q.topicId));
  const presentDbs = new Set(state.databases.map((db) => db.id));
  const current = new Set(state.installedResources);

  if (current.has("sql-complete")) {
    current.add("sql-basics");
    current.add("sql-advanced");
  }
  if (current.has("sql-basics") && current.has("sql-advanced")) {
    current.add("sql-complete");
  }

  return OFFICIAL_RESOURCES.filter((resource) => {
    if (!current.has(resource.id)) return false;
    if (resource.kind === "notes") return state.notes.length > 0;
    const hasRequiredDbs = resource.requiredDatasetIds.every((id) =>
      presentDbs.has(id),
    );
    if (!hasRequiredDbs) return false;
    if (resource.topics !== null) {
      return resource.topics.some((topic) => presentTopics.has(topic));
    }
    const basicsResource = OFFICIAL_RESOURCES.find((r) => r.id === "sql-basics");
    const advancedResource = OFFICIAL_RESOURCES.find(
      (r) => r.id === "sql-advanced",
    );
    const hasBasics =
      basicsResource?.topics?.some((topic) => presentTopics.has(topic)) ?? false;
    const hasAdvanced =
      advancedResource?.topics?.some((topic) => presentTopics.has(topic)) ??
      false;
    return hasBasics && hasAdvanced;
  }).map((resource) => resource.id);
}
