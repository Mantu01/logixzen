"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  Search,
  Sparkles,
} from "lucide-react";
import type { Question, Topic } from "@logixzen/shared/content";
import { PageShell } from "@logixzen/ui/components/page-header";
import { TopicRow } from "@logixzen/ui/components/topic-row";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import { Skeleton } from "@logixzen/ui/components/ui/skeleton";
import { cn } from "@logixzen/ui/lib/utils";
import { loadAllTopicsCatalog } from "@/lib/content/clientLoaders";
import { useProgressStore } from "@/stores/useProgressStore";

export function TopicListContent(): React.ReactElement {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [questionsByTopic, setQuestionsByTopic] = useState<
    Record<string, Question[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unsolved">("all");

  const solvedQuestions = useProgressStore((s) => s.solvedQuestions);
  const lastPosition = useProgressStore((s) => s.lastPosition);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const catalog = await loadAllTopicsCatalog();
        setTopics(catalog.topics);
        setQuestionsByTopic(catalog.questionsByTopic);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const allQuestions = useMemo(
    () => Object.values(questionsByTopic).flat(),
    [questionsByTopic],
  );

  const totalQuestions = allQuestions.length;
  const totalSolved = useMemo(
    () => allQuestions.filter((q) => solvedQuestions.has(q.id)).length,
    [allQuestions, solvedQuestions],
  );
  const completionPct =
    totalQuestions === 0
      ? 0
      : Math.round((totalSolved / totalQuestions) * 100);

  const resumeQuestion = useMemo(
    () =>
      lastPosition
        ? (allQuestions.find((q) => q.id === lastPosition.questionId) ?? null)
        : null,
    [allQuestions, lastPosition],
  );

  const topicRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return topics
      .map((t) => {
        const qs = questionsByTopic[t.id] ?? [];
        const solved = qs.filter((q) => solvedQuestions.has(q.id)).length;
        return {
          id: t.id,
          title: t.title,
          description: t.description,
          total: qs.length,
          solved,
          easy: qs.filter((q) => q.difficulty === "easy").length,
          medium: qs.filter((q) => q.difficulty === "medium").length,
          hard: qs.filter((q) => q.difficulty === "hard").length,
        };
      })
      .filter((topic) => {
        if (filter === "unsolved" && topic.total > 0 && topic.solved >= topic.total) {
          return false;
        }
        if (term === "") return true;
        return (
          topic.id.toLowerCase().includes(term) ||
          topic.title.toLowerCase().includes(term) ||
          (topic.description?.toLowerCase().includes(term) ?? false)
        );
      });
  }, [topics, questionsByTopic, solvedQuestions, filter, search]);

  return (
    <PageShell
      title="Practice"
      subtitle={
        loading
          ? undefined
          : `${topics.length} topics · ${totalSolved}/${totalQuestions} solved`
      }
      actions={
        <div className="flex h-7 items-center gap-1.5 border border-border bg-surface-alt px-2 font-mono text-[10px] uppercase tracking-wider text-muted">
          <span className="size-1.5 bg-primary" />
          SQLITE WASM
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4 sm:px-5 sm:py-5">
        <div className="grid grid-cols-1 divide-y divide-border border border-border bg-surface md:grid-cols-[1fr_1fr_auto] md:divide-x md:divide-y-0">
          <div className="flex flex-col justify-between gap-2 px-4 py-3">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="section-label">Workspace Mastery</span>
              <span className="numeric font-mono font-semibold text-foreground">
                {completionPct}%
              </span>
            </div>
            <div className="h-1.5 w-full bg-surface-alt">
              <div
                className={cn(
                  "h-full transition-[width] duration-300",
                  completionPct === 100 ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${completionPct}%` }}
              />
            </div>
            <div className="numeric flex items-center gap-3 font-mono text-[10.5px] text-muted-dim">
              <span>{totalSolved} solved</span>
              <span>
                {Math.max(0, totalQuestions - totalSolved)} remaining
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center border border-border bg-surface-alt text-primary">
                <Layers className="size-4" />
              </span>
              <div>
                <div className="text-[12px] font-semibold text-foreground">
                  {totalQuestions} challenges
                </div>
                <div className="text-[10.5px] text-muted-dim">
                  {topics.length} curated topics
                </div>
              </div>
            </div>
            {completionPct === 100 && totalQuestions > 0 ? (
              <CheckCircle2 className="size-4 shrink-0 text-success" />
            ) : null}
          </div>

          {resumeQuestion && lastPosition ? (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 max-w-48">
                <div className="flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wider text-primary">
                  <Sparkles className="size-2.5" />
                  Resume
                </div>
                <div className="mt-0.5 truncate text-[12px] font-medium text-foreground">
                  {resumeQuestion.title}
                </div>
              </div>
              <Button asChild size="sm" className="h-7 shrink-0 text-[11px]">
                <Link
                  href={`/learn/${lastPosition.topicId}/${lastPosition.questionId}`}
                >
                  Open
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex items-center px-4 py-3 text-[11px] text-muted-dim">
              Pick a topic to practice
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-dim" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search topics"
                aria-label="Search topics"
                className="h-8 w-full pl-8"
              />
            </div>
            <div className="flex border border-border">
              {(["all", "unsolved"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={cn(
                    "h-8 px-3 text-[11.5px] capitalize transition-colors",
                    filter === value
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="divide-y divide-border border border-border bg-surface">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="px-4 py-3">
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
          ) : topicRows.length === 0 ? (
            <p className="border border-border bg-surface px-4 py-10 text-center text-[12.5px] text-muted-dim">
              No topics match the current filter.
            </p>
          ) : (
            <div className="divide-y divide-border border border-border bg-surface">
              {topicRows.map((topic, index) => (
                <TopicRow
                  key={topic.id}
                  href={`/learn/${topic.id}`}
                  index={index}
                  title={topic.title}
                  description={topic.description}
                  solved={topic.solved}
                  total={topic.total}
                  easy={topic.easy}
                  medium={topic.medium}
                  hard={topic.hard}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
