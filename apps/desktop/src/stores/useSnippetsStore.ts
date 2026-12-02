import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nativeStorage } from "@/lib/native-storage";

interface Snippet {
  id: string;
  title: string;
  sql: string;
  createdAt: number;
}

interface SnippetsState {
  snippets: Snippet[];
  addSnippet: (input: { id: string; title: string; sql: string }) => void;
  removeSnippet: (id: string) => void;
}

export const useSnippetsStore = create<SnippetsState>()(
  persist(
    (set) => ({
      snippets: [],
      addSnippet: (input) => {
        const snippet: Snippet = {
          id: input.id,
          title: input.title,
          sql: input.sql,
          createdAt: Date.now(),
        };
        set((state) => ({ snippets: [snippet, ...state.snippets] }));
      },
      removeSnippet: (id) =>
        set((state) => ({
          snippets: state.snippets.filter((snippet) => snippet.id !== id),
        })),
    }),
    {
      name: "logixzen_snippets",
      storage: createJSONStorage(() => nativeStorage),
    },
  ),
);
