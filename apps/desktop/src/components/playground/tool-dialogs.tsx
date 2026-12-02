"use client";

import { useCallback } from "react";
import {
  HistoryDialog as SharedHistoryDialog,
  RunButton,
  SnippetsDialog as SharedSnippetsDialog,
} from "@logixzen/ui/components/playground-dialogs";
import { useQueryHistoryStore } from "@/stores/useQueryHistoryStore";
import { useSnippetsStore } from "@/stores/useSnippetsStore";

export { RunButton };

export function HistoryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onPick: (sql: string) => void;
}): React.ReactElement {
  const history = useQueryHistoryStore((state) => state.history);
  const clearHistory = useQueryHistoryStore((state) => state.clearHistory);

  return (
    <SharedHistoryDialog
      open={open}
      onOpenChange={onOpenChange}
      history={history}
      onClear={clearHistory}
      onPick={onPick}
    />
  );
}

export function SnippetsDialog({
  sql,
  open,
  onOpenChange,
  onPick,
}: {
  sql: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onPick: (sql: string) => void;
}): React.ReactElement {
  const snippets = useSnippetsStore((state) => state.snippets);
  const addSnippet = useSnippetsStore((state) => state.addSnippet);
  const removeSnippet = useSnippetsStore((state) => state.removeSnippet);

  const handleSave = useCallback(
    (title: string, content: string) => {
      addSnippet({
        id: `snippet-${crypto.randomUUID()}`,
        title,
        sql: content,
      });
    },
    [addSnippet],
  );

  return (
    <SharedSnippetsDialog
      sql={sql}
      open={open}
      onOpenChange={onOpenChange}
      snippets={snippets}
      onSave={handleSave}
      onDelete={removeSnippet}
      onPick={onPick}
    />
  );
}
