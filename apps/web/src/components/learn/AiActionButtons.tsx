"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Lightbulb,
  Loader2,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import type { Dataset, Question } from "@logixzen/shared/content";
import { Button } from "@logixzen/ui/components/ui/button";
import type { QueryExplanationRequest } from "@/features/ai/AiPrompts";
import { useAiStore } from "@/stores/useAiStore";

interface AiActionButtonsProps {
  question: Question;
  dataset?: Dataset;
  studentAnswer: string;
  hintsRevealed?: number;
  errorMessage: string | null;
  onHint: (hint: string) => void;
  onExplainError: (explanation: string) => void;
  onExplainQuery: (explanation: string) => void;
}

export function AiActionButtons({
  question,
  studentAnswer,
  hintsRevealed = 0,
  errorMessage,
  onHint,
  onExplainError,
  onExplainQuery,
}: AiActionButtonsProps): React.ReactElement {
  const { apiKey, generateHint, explainError, explainQuery } = useAiStore();
  const [isLoading, setIsLoading] = useState<string | null>(null);

  const handleHint = useCallback(async (): Promise<void> => {
    setIsLoading("hint");
    try {
      const hint = await generateHint({
        question,
        currentHintIndex: hintsRevealed,
        studentAttemptCount: 0,
        privacySettings: {
          sendSchemaOnly: true,
          sendHistory: false,
          sendProgress: false,
        },
      });
      onHint(hint);
    } finally {
      setIsLoading(null);
    }
  }, [generateHint, question, hintsRevealed, onHint]);

  const handleExplainError = useCallback(async (): Promise<void> => {
    if (!errorMessage) return;
    setIsLoading("error");
    try {
      const explanation = await explainError({
        question,
        sql: studentAnswer,
        errorMessage,
        privacySettings: {
          sendSchemaOnly: true,
          sendHistory: false,
          sendProgress: false,
        },
      });
      onExplainError(explanation);
    } finally {
      setIsLoading(null);
    }
  }, [explainError, question, studentAnswer, errorMessage, onExplainError]);

  const handleExplainQuery = useCallback(async (): Promise<void> => {
    if (!studentAnswer.trim()) return;
    setIsLoading("query");
    try {
      const explanation = await explainQuery({
        question,
        sql: studentAnswer,
        privacySettings: {
          sendSchemaOnly: true,
          sendHistory: false,
          sendProgress: false,
        },
      } as QueryExplanationRequest);
      onExplainQuery(explanation);
    } finally {
      setIsLoading(null);
    }
  }, [explainQuery, question, studentAnswer, onExplainQuery]);

  if (!apiKey) {
    return (
      <Button asChild variant="ghost" size="sm" className="hidden h-7 px-2 text-[11px] text-muted sm:inline-flex">
        <Link href="/settings">
          <Sparkles className="text-primary" data-icon="inline-start" />
          Setup AI
        </Link>
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 border-border px-2 text-[11px]"
        onClick={() => void handleHint()}
        disabled={isLoading !== null}
      >
        {isLoading === "hint" ? (
          <Loader2 className="animate-spin" data-icon="inline-start" />
        ) : (
          <Lightbulb data-icon="inline-start" />
        )}
        <span className="hidden sm:inline">AI Hint</span>
      </Button>

      {errorMessage ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 border-border px-2 text-[11px]"
          onClick={() => void handleExplainError()}
          disabled={isLoading !== null}
        >
          {isLoading === "error" ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : (
            <MessageSquare data-icon="inline-start" />
          )}
          <span className="hidden sm:inline">Explain Error</span>
        </Button>
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 border-border px-2 text-[11px]"
        onClick={() => void handleExplainQuery()}
        disabled={isLoading !== null || !studentAnswer.trim()}
      >
        {isLoading === "query" ? (
          <Loader2 className="animate-spin" data-icon="inline-start" />
        ) : (
          <FileText data-icon="inline-start" />
        )}
        <span className="hidden sm:inline">Explain</span>
      </Button>
    </div>
  );
}
