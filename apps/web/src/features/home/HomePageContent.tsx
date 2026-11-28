"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Database,
  Flame,
  Layers,
  Play,
  Target,
  Trophy,
} from "lucide-react";
import type { Question, Topic } from "@logixzen/shared/content";
import { PageShell } from "@logixzen/ui/components/page-header";
import { StatTile } from "@logixzen/ui/components/stat-tile";
import { TopicRow } from "@logixzen/ui/components/topic-row";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";
import { Skeleton } from "@logixzen/ui/components/ui/skeleton";
import { loadAllTopicsCatalog } from "@/lib/content/clientLoaders";
import { useProgressStore } from "@/stores/useProgressStore";

export function HomePageContent(): React.ReactElement {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [questionsByTopic, setQuestionsByTopic] = useState<
    Record<string, Question[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const totalPoints = useProgressStore((s) => s.totalPoints);
  const streak = useProgressStore((s) => s.streak);
  const solvedQuestions = useProgressStore((s) => s.solvedQuestions);
  const lastPosition = useProgressStore((s) => s.lastPosition);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const catalog = await loadAllTopicsCatalog();
        setTopics(catalog.topics);
        setQuestionsByTopic(catalog.questionsByTopic);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const totalQuestions = useMemo(
    () =>
      Object.values(questionsByTopic).reduce((sum, qs) => sum + qs.length, 0),
    [questionsByTopic],
  );

  const solvedInCatalog = useMemo(() => {
    let count = 0;
    for (const qs of Object.values(questionsByTopic)) {
      for (const q of qs) {
        if (solvedQuestions.has(q.id)) count += 1;
      }
    }
    return count;
  }, [questionsByTopic, solvedQuestions]);

  const pct =
    totalQuestions === 0
      ? 0
      : Math.round((solvedInCatalog / totalQuestions) * 100);

  return (
    <PageShell
      title="Overview"
      subtitle="Browser SQLite WASM sandbox and interactive practice"
      actions={
        <div className="flex items-center gap-1.5">
          {lastPosition ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 border-border text-[11px]"
            >
              <Link
                href={`/learn/${lastPosition.topicId}/${lastPosition.questionId}`}
              >
                <Play data-icon="inline-start" />
                Resume
              </Link>
            </Button>
          ) : null}
          <div className="flex h-7 items-center gap-1.5 border border-border bg-surface-alt px-2 font-mono text-[10px] uppercase tracking-wider text-muted">
            <span className="size-1.5 bg-primary" />
            <span>SQLite WASM</span>
          </div>
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile
            label="Completion"
            value={`${pct}%`}
            hint={`${solvedInCatalog} of ${totalQuestions} questions`}
            icon={<Target className="size-3.5" />}
            accent
          />
          <StatTile
            label="Points"
            value={String(totalPoints)}
            hint="earned"
            icon={<Trophy className="size-3.5" />}
          />
          <StatTile
            label="Current streak"
            value={`${streak.currentStreak}d`}
            hint={`longest ${streak.longestStreak}d`}
            icon={<Flame className="size-3.5" />}
          />
          <StatTile
            label="Curriculum"
            value={String(topics.length)}
            hint={`${totalQuestions} challenges`}
            icon={<Layers className="size-3.5" />}
          />
        </div>

        <div className="grid grid-cols-1 divide-y divide-border border border-border bg-surface md:grid-cols-2 md:divide-x md:divide-y-0">
          <Link
            href="/playground"
            className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover"
          >
            <span className="flex size-8 shrink-0 items-center justify-center border border-border bg-surface-alt text-primary">
              <Database className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground group-hover:text-primary">
                SQL Editor
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-muted-dim">
                Write queries, inspect schema, and export results in SQLite WASM
              </p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-dim opacity-0 transition-opacity group-hover:opacity-100" />
          </Link>

          <Link
            href="/learn"
            className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover"
          >
            <span className="flex size-8 shrink-0 items-center justify-center border border-border bg-surface-alt text-primary">
              <BookOpen className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground group-hover:text-primary">
                Practice Topics
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-muted-dim">
                Solve graded SQL challenges organized by concept
              </p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-dim opacity-0 transition-opacity group-hover:opacity-100" />
          </Link>
        </div>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="section-label">Topics</span>
            {!loading && totalQuestions > 0 ? (
              <span className="numeric font-mono text-[10.5px] text-muted-dim">
                {solvedInCatalog}/{totalQuestions} solved
              </span>
            ) : null}
          </div>

          {loading ? (
            <div className="divide-y divide-border border border-border bg-surface">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="px-4 py-3">
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
          ) : error ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription className="font-mono text-xs">
                {error}
              </AlertDescription>
            </Alert>
          ) : (
            <div className="divide-y divide-border border border-border bg-surface">
              {topics.map((topic, index) => {
                const qs = questionsByTopic[topic.id] ?? [];
                return (
                  <TopicRow
                    key={topic.id}
                    href={`/learn/${topic.id}`}
                    index={index}
                    title={topic.title}
                    description={topic.description}
                    solved={qs.filter((q) => solvedQuestions.has(q.id)).length}
                    total={qs.length}
                    easy={qs.filter((q) => q.difficulty === "easy").length}
                    medium={qs.filter((q) => q.difficulty === "medium").length}
                    hard={qs.filter((q) => q.difficulty === "hard").length}
                  />
                );
              })}
            </div>
          )}
        </section>
      </div>
    </PageShell>
  );
}
