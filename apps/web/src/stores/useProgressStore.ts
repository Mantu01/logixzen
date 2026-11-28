import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface QuestionResult {
  timestamp: number;
  attempts: number;
  bestTimeMs: number;
  hintsUsed: number;
}

export interface StreakState {
  currentStreak: number;
  lastActiveDate: string;
  longestStreak: number;
}

export interface BadgeState {
  earned: Map<string, { timestamp: number }>;
}

export interface SettingsState {
  theme: "light" | "dark" | "system";
  editorFontSize: number;
}

export interface ImportProgressData {
  solvedQuestions: [string, QuestionResult][];
  totalPoints: number;
  streak: StreakState;
  badges: [string, { timestamp: number }][];
  lastPosition: { topicId: string; questionId: string } | null;
  exportedAt: string;
}

interface ProgressState {
  solvedQuestions: Map<string, QuestionResult>;
  totalPoints: number;
  streak: StreakState;
  lastPosition: { topicId: string; questionId: string } | null;
  badges: BadgeState;
  settings: SettingsState;
}

interface ProgressActions {
  markSolved: (questionId: string, timeMs: number, hintsUsed: number) => void;
  addPoints: (points: number) => void;
  updateStreak: () => void;
  earnBadge: (badgeId: string) => void;
  saveLastPosition: (topicId: string, questionId: string) => void;
  exportProgress: () => string;
  importProgress: (data: string) => void;
  setTheme: (theme: "light" | "dark" | "system") => void;
  setFontSize: (size: number) => void;
  resetProgress: () => void;
}

type ProgressStore = ProgressState & ProgressActions;

function safeMap<T>(value: unknown): Map<string, T> {
  const map = new Map<string, T>();
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string" &&
        typeof entry[1] === "object" &&
        entry[1] !== null
      ) {
        map.set(entry[0], entry[1] as T);
      }
    }
    return map;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (typeof item === "object" && item !== null) {
        map.set(key, item as T);
      }
    }
  }
  return map;
}

const EMPTY_STREAK: StreakState = {
  currentStreak: 0,
  lastActiveDate: "",
  longestStreak: 0,
};

export const useProgressStore = create<ProgressStore>()(
  persist(
    (set, get) => ({
      solvedQuestions: new Map(),
      totalPoints: 0,
      streak: EMPTY_STREAK,
      lastPosition: null,
      badges: { earned: new Map() },
      settings: { theme: "system", editorFontSize: 14 },

      markSolved: (questionId, timeMs, hintsUsed) =>
        set((state) => {
          const newSolved = new Map(state.solvedQuestions);
          const existing = newSolved.get(questionId);
          newSolved.set(questionId, {
            timestamp: Date.now(),
            attempts: (existing?.attempts ?? 0) + 1,
            bestTimeMs: Math.min(timeMs, existing?.bestTimeMs ?? Infinity),
            hintsUsed,
          });
          return { solvedQuestions: newSolved };
        }),

      addPoints: (points) =>
        set((state) => ({
          totalPoints: state.totalPoints + points,
        })),

      updateStreak: () =>
        set((state) => {
          const today = new Date().toISOString().split("T")[0] ?? "";
          const yesterday =
            new Date(Date.now() - 86400000).toISOString().split("T")[0] ?? "";

          let newStreak: number;
          if (state.streak.lastActiveDate === today) {
            newStreak = state.streak.currentStreak;
          } else if (state.streak.lastActiveDate === yesterday) {
            newStreak = state.streak.currentStreak + 1;
          } else {
            newStreak = 1;
          }

          return {
            streak: {
              currentStreak: newStreak,
              lastActiveDate: today,
              longestStreak: Math.max(newStreak, state.streak.longestStreak),
            },
          };
        }),

      earnBadge: (badgeId) =>
        set((state) => {
          const newEarned = new Map(state.badges.earned);
          if (!newEarned.has(badgeId)) {
            newEarned.set(badgeId, { timestamp: Date.now() });
          }
          return { badges: { earned: newEarned } };
        }),

      saveLastPosition: (topicId, questionId) =>
        set({ lastPosition: { topicId, questionId } }),

      exportProgress: () => {
        const state = get();
        return JSON.stringify({
          solvedQuestions: Array.from(state.solvedQuestions.entries()),
          totalPoints: state.totalPoints,
          streak: state.streak,
          badges: Array.from(state.badges.earned.entries()),
          lastPosition: state.lastPosition,
          exportedAt: new Date().toISOString(),
        });
      },

      importProgress: (data) => {
        const parsed = JSON.parse(data) as Partial<ImportProgressData>;
        set({
          solvedQuestions: safeMap<QuestionResult>(parsed.solvedQuestions),
          totalPoints:
            typeof parsed.totalPoints === "number" ? parsed.totalPoints : 0,
          streak: parsed.streak ?? EMPTY_STREAK,
          badges: {
            earned: safeMap<{ timestamp: number }>(parsed.badges),
          },
          lastPosition: parsed.lastPosition ?? null,
        });
      },

      setTheme: (theme) =>
        set((state) => ({
          settings: { ...state.settings, theme },
        })),

      setFontSize: (size) =>
        set((state) => ({
          settings: { ...state.settings, editorFontSize: size },
        })),

      resetProgress: () =>
        set({
          solvedQuestions: new Map(),
          totalPoints: 0,
          streak: EMPTY_STREAK,
          badges: { earned: new Map() },
          lastPosition: null,
        }),
    }),
    {
      name: "logixzen-progress",
      version: 2,
      partialize: (state) => ({
        solvedQuestions: Array.from(state.solvedQuestions.entries()),
        totalPoints: state.totalPoints,
        streak: state.streak,
        lastPosition: state.lastPosition,
        badges: Array.from(state.badges.earned.entries()),
        settings: state.settings,
      }),
      merge: (persisted, current) => {
        const value = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          solvedQuestions: safeMap<QuestionResult>(value.solvedQuestions),
          totalPoints:
            typeof value.totalPoints === "number"
              ? value.totalPoints
              : current.totalPoints,
          streak:
            (value.streak as StreakState | undefined) ?? current.streak,
          lastPosition:
            (value.lastPosition as ProgressState["lastPosition"] | undefined) ??
            null,
          badges: {
            earned: safeMap<{ timestamp: number }>(value.badges),
          },
          settings: {
            ...current.settings,
            ...((value.settings as Partial<SettingsState> | undefined) ?? {}),
          },
        };
      },
      migrate: (persisted) => {
        const value = (persisted ?? {}) as Record<string, unknown>;
        const rawBadges = value.badges as
          | { earned?: unknown }
          | [string, { timestamp: number }][]
          | undefined;
        const badgeEntries = Array.isArray(rawBadges)
          ? rawBadges
          : rawBadges?.earned;
        return {
          solvedQuestions: Array.from(
            safeMap<QuestionResult>(value.solvedQuestions).entries(),
          ),
          totalPoints:
            typeof value.totalPoints === "number" ? value.totalPoints : 0,
          streak: (value.streak as StreakState | undefined) ?? EMPTY_STREAK,
          lastPosition:
            (value.lastPosition as ProgressState["lastPosition"] | undefined) ??
            null,
          badges: Array.from(
            safeMap<{ timestamp: number }>(badgeEntries).entries(),
          ),
          settings: {
            theme: "system" as const,
            editorFontSize: 14,
            ...((value.settings as Partial<SettingsState> | undefined) ?? {}),
          },
        };
      },
    },
  ),
);
