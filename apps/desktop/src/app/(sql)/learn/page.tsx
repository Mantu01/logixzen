"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  Play,
  Search,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { TopicRow } from "@logixzen/ui/components/topic-row";
import { LoadingState } from "@logixzen/ui/components/ui/spinner";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@logixzen/ui/components/ui/input-group";
import { Progress } from "@logixzen/ui/components/ui/progress";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import { DEFAULT_WORKSPACE_ID } from "@/lib/categories";
import { dialectLabel } from "@/shared/dialect-sql";
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useSqlStore } from "@/sql/useSqlStore";

export default function LearnPage(): React.ReactElement {
  const allQuestions = usePackStore((state) => state.questions);
  const topicsMeta = usePackStore((state) => state.topics);
  const workspaces = usePackStore((state) => state.workspaces);
  const activeWorkspaceId =
    usePackStore((state) => state.activeWorkspaceId) || DEFAULT_WORKSPACE_ID;
  const questionWorkspace = usePackStore((state) => state.questionWorkspace);
  const hydrated = usePackStore((state) => state.hydrated);
  const solved = useProgressStore((state) => state.solvedQuestions);
  const revealedSolutions = useProgressStore((state) => state.revealedSolutions);
  const lastPosition = useProgressStore((state) => state.lastPosition);
  const activeDialect = useSqlStore((state) => state.activeDialect);

  const activeWorkspace = useMemo(
    () =>
      workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0],
    [workspaces, activeWorkspaceId],
  );

  const questions = useMemo(
    () =>
      allQuestions.filter(
        (q) =>
          (questionWorkspace[q.id] ?? DEFAULT_WORKSPACE_ID) ===
          activeWorkspaceId,
      ),
    [allQuestions, questionWorkspace, activeWorkspaceId],
  );

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unsolved">("all");

  const topics = useMemo(() => {
    const map = new Map<
      string,
      { total: number; solved: number; difficulties: Map<string, number> }
    >();
    for (const question of questions) {
      const entry = map.get(question.topicId) ?? {
        total: 0,
        solved: 0,
        difficulties: new Map(),
      };
      entry.total += 1;
      if (solved.has(question.id)) entry.solved += 1;
      entry.difficulties.set(
        question.difficulty,
        (entry.difficulties.get(question.difficulty) ?? 0) + 1,
      );
      map.set(question.topicId, entry);
    }
    return Array.from(map.entries())
      .map(([id, value]) => ({
        id,
        title:
          topicsMeta.find((t) => t.id === id)?.title ??
          id.replace(/[-_]/g, " "),
        description: topicsMeta.find((t) => t.id === id)?.description,
        ...value,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [questions, topicsMeta, solved]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return topics.filter((topic) => {
      if (filter === "unsolved" && topic.solved === topic.total) return false;
      if (term === "") return true;
      return (
        topic.id.toLowerCase().includes(term) ||
        topic.title.toLowerCase().includes(term)
      );
    });
  }, [topics, search, filter]);

  const totalSolved = topics.reduce((sum, topic) => sum + topic.solved, 0);
  const workspacePenalty = useMemo(() => {
    let count = 0;
    let penalty = 0;
    for (const question of questions) {
      if (solved.has(question.id)) continue;
      const record = revealedSolutions.get(question.id);
      if (record) {
        count += 1;
        penalty += record.penaltyPoints;
      }
    }
    return { count, penalty };
  }, [questions, solved, revealedSolutions]);
  const completionPct =
    questions.length === 0
      ? 0
      : Math.round((totalSolved / questions.length) * 100);
  const resumeQuestion = useMemo(
    () =>
      lastPosition
        ? (questions.find((q) => q.id === lastPosition.questionId) ?? null)
        : null,
    [questions, lastPosition],
  );
  if (!hydrated) {
    return <LoadingState />;
  }
  return (
    <PageShell
      title="Practice"
      subtitle={`${activeWorkspace?.name ?? "Workspace"} · ${topics.length} topic${topics.length === 1 ? "" : "s"} · ${totalSolved}/${questions.length} solved`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/engines"
            className="flex h-7 items-center gap-1.5 border border-border bg-surface-alt px-2 font-mono text-[10px] uppercase tracking-wider text-muted transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <span className="size-1.5 bg-primary" />
            {dialectLabel(activeDialect)}
          </Link>
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-5 py-5">
        <div className="grid grid-cols-1 divide-y divide-border border border-border bg-surface md:grid-cols-[1fr_1fr_auto] md:divide-x md:divide-y-0">
          <div className="flex flex-col justify-between gap-2 px-4 py-3">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="section-label">Workspace Mastery</span>
              <span className="numeric font-mono font-semibold text-foreground">
                {completionPct}%
              </span>
            </div>
            <Progress
              value={completionPct}
              indicatorClassName={
                completionPct === 100 ? "bg-success" : undefined
              }
            />
            <div className="numeric flex flex-wrap items-center gap-3 font-mono text-[10.5px] text-muted-dim">
              <span>{totalSolved} solved</span>
              <span>{Math.max(0, questions.length - totalSolved)} remaining</span>
              {workspacePenalty.penalty > 0 ? (
                <span className="text-error">
                  {workspacePenalty.count} solution viewed (−{workspacePenalty.penalty} pts)
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center border border-border bg-surface-alt text-primary">
                <Layers className="size-4" />
              </span>
              <div>
                <div className="text-[12px] font-semibold text-foreground">
                  {questions.length} challenges
                </div>
                <div className="text-[10.5px] text-muted-dim">
                  {topics.length} topic{topics.length === 1 ? "" : "s"}
                </div>
              </div>
            </div>
            {completionPct === 100 && questions.length > 0 ? (
              <CheckCircle2 className="size-4 shrink-0 text-success" />
            ) : null}
          </div>

          {resumeQuestion && lastPosition ? (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 max-w-48">
                <div className="flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wider text-primary">
                  <Play className="size-2.5" />
                  Resume
                </div>
                <div className="mt-0.5 truncate text-[12px] font-medium text-foreground">
                  {resumeQuestion.title}
                </div>
              </div>
              <Button asChild size="sm" className="h-7 shrink-0 text-[11px]">
                <Link
                  href={`/learn/practice?topic=${lastPosition.topicId}&q=${lastPosition.questionId}`}
                >
                  Open
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex items-center px-4 py-3 text-[11px] text-muted-dim">
              Select a topic to begin practicing.
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <InputGroup className="w-full sm:w-64">
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search topics"
                  aria-label="Search topics"
                />
              </InputGroup>
              <ToggleGroup
                type="single"
                value={filter}
                onValueChange={(value) => {
                  if (value === "all" || value === "unsolved") {
                    setFilter(value);
                  }
                }}
              >
                <ToggleGroupItem value="all" className="h-8 px-3 text-[11.5px]">
                  All
                </ToggleGroupItem>
                <ToggleGroupItem value="unsolved" className="h-8 px-3 text-[11.5px]">
                  Unsolved
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            {visible.length === 0 ? (
              <p className="border border-border bg-surface px-4 py-10 text-center text-[12.5px] text-muted-dim">
                {questions.length === 0
                  ? "No questions installed yet."
                  : "No topics match the current filter."}
                {questions.length === 0 ? (
                  <>
                    {" "}
                    <Link
                      href="/import/resources"
                      className="text-primary hover:underline"
                    >
                      Browse Resource Library
                    </Link>
                  </>
                ) : null}
              </p>
            ) : (
              <div className="divide-y divide-border border border-border bg-surface">
                {visible.map((topic, index) => (
                  <TopicRow
                    key={topic.id}
                    href={`/learn/topic?id=${topic.id}`}
                    index={index}
                    title={topic.title}
                    description={topic.description}
                    solved={topic.solved}
                    total={topic.total}
                    easy={topic.difficulties.get("easy") ?? 0}
                    medium={topic.difficulties.get("medium") ?? 0}
                    hard={topic.difficulties.get("hard") ?? 0}
                  />
                ))}
              </div>
            )}
        </div>
      </div>
    </PageShell>
  );
}
