"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Search } from "lucide-react";
import {
  formatQuestionDescription,
  getTopicsOrdered,
  type Question,
  type Topic,
} from "@logixzen/shared/content";
import { PageShell } from "@logixzen/ui/components/page-header";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import { Skeleton } from "@logixzen/ui/components/ui/skeleton";
import { cn } from "@logixzen/ui/lib/utils";
import { loadQuestionsCached } from "@/lib/content/clientLoaders";
import { useProgressStore } from "@/stores/useProgressStore";

interface QuestionListProps {
  topicId: string;
}

const TYPE_LABELS: Record<Question["type"], string> = {
  query: "SQL",
  "debug-query": "DEBUG",
  "dml-check": "DML",
  "predict-output": "OUTPUT",
  "mcq-single": "MCQ",
  "mcq-multi": "MULTI",
  "fill-blank": "BLANK",
};

export function QuestionListContent({
  topicId,
}: QuestionListProps): React.ReactElement {
  const [topic, setTopic] = useState<Topic | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<"all" | "easy" | "medium" | "hard">(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<"all" | "unsolved">("all");

  const solvedQuestions = useProgressStore((s) => s.solvedQuestions);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const allTopics = getTopicsOrdered();
        const found = allTopics.find((t) => t.id === topicId);
        if (found) setTopic(found);

        const qs = await loadQuestionsCached(topicId);
        setQuestions(qs);
      } finally {
        setLoading(false);
      }
    })();
  }, [topicId]);

  const difficultyCounts = useMemo(() => {
    const counts = { all: questions.length, easy: 0, medium: 0, hard: 0 };
    for (const q of questions) {
      counts[q.difficulty] += 1;
    }
    return counts;
  }, [questions]);

  const solvedCount = useMemo(
    () => questions.filter((q) => solvedQuestions.has(q.id)).length,
    [questions, solvedQuestions],
  );
  const pct =
    questions.length === 0
      ? 0
      : Math.round((solvedCount / questions.length) * 100);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return questions.filter((q) => {
      if (difficulty !== "all" && q.difficulty !== difficulty) return false;
      if (statusFilter === "unsolved" && solvedQuestions.has(q.id)) {
        return false;
      }
      if (!term) return true;
      return (
        q.title.toLowerCase().includes(term) ||
        formatQuestionDescription(q.description).toLowerCase().includes(term) ||
        q.tags.some((tag) => tag.toLowerCase().includes(term))
      );
    });
  }, [questions, search, difficulty, statusFilter, solvedQuestions]);

  return (
    <PageShell
      title={loading ? "Loading..." : (topic?.title ?? topicId)}
      subtitle={
        loading
          ? undefined
          : `${solvedCount}/${questions.length} solved (${pct}%) · SQLite WASM`
      }
      backHref="/learn"
      showBack
      breadcrumbs={[
        { label: "Practice", href: "/learn" },
        { label: loading ? "..." : (topic?.title ?? topicId) },
      ]}
      actions={
        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-7 border-border text-[11px]"
        >
          <Link href="/learn">
            <ChevronLeft data-icon="inline-start" />
            All topics
          </Link>
        </Button>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4 sm:px-5 sm:py-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-dim" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search questions or tags"
              aria-label="Search questions"
              className="h-8 w-full pl-8"
            />
          </div>

          <div className="flex overflow-x-auto border border-border bg-surface">
            {(["all", "easy", "medium", "hard"] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setDifficulty(level)}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-[11px] capitalize transition-colors",
                  difficulty === level
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                <span>{level}</span>
                <span className="numeric font-mono text-[9.5px] opacity-70">
                  {difficultyCounts[level]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex border border-border bg-surface">
            {(["all", "unsolved"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={cn(
                  "h-8 px-2.5 text-[11px] capitalize transition-colors",
                  statusFilter === mode
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-border border border-border bg-surface">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="px-4 py-3">
                <Skeleton className="h-8 w-full" />
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <p className="border border-border bg-surface px-4 py-10 text-center text-[12.5px] text-muted-dim">
            No questions match the current filters.
          </p>
        ) : (
          <div className="divide-y divide-border border border-border bg-surface">
            {visible.map((question, idx) => {
              const solved = solvedQuestions.has(question.id);
              return (
                <Link
                  key={question.id}
                  href={`/learn/${topicId}/${question.id}`}
                  className="group flex min-h-13 items-center gap-3 px-4 py-2 transition-colors hover:bg-surface-hover"
                >
                  <span
                    className={cn(
                      "numeric flex size-6 shrink-0 items-center justify-center border font-mono text-[10px]",
                      solved
                        ? "border-success/40 bg-success/10 text-success"
                        : "border-border text-muted-dim",
                    )}
                  >
                    {solved ? <Check className="size-3.5" /> : idx + 1}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {question.title}
                    </span>
                    <span className="block truncate text-[10.5px] text-muted-dim">
                      {question.tags.join(" · ") || question.description.summary}
                    </span>
                  </span>

                  <span className="hidden shrink-0 border border-border bg-surface-alt px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-muted-dim sm:inline">
                    {TYPE_LABELS[question.type]}
                  </span>

                  <span
                    className={cn(
                      "shrink-0 border px-1.5 py-px text-[9.5px] font-medium uppercase tracking-wider",
                      question.difficulty === "easy" &&
                        "border-success/40 text-success",
                      question.difficulty === "medium" &&
                        "border-warning/40 text-warning",
                      question.difficulty === "hard" &&
                        "border-error/40 text-error",
                    )}
                  >
                    {question.difficulty}
                  </span>

                  <span className="numeric w-11 shrink-0 text-right font-mono text-[10.5px] text-muted-dim">
                    {question.points} pts
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </PageShell>
  );
}
