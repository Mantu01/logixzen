"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Group,
  Panel,
  Separator,
  usePanelRef,
  type PanelSize,
} from "react-resizable-panels";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Loader2,
  Play,
  Sparkles,
} from "lucide-react";
import { BADGE_DEFINITIONS } from "@logixzen/shared/badges";
import type { Question } from "@logixzen/shared/content";
import type { SqlResult } from "@logixzen/shared/sql-engine";
import { PageShell } from "@logixzen/ui/components/page-header";
import {
  AnswerInputs,
  GradeReport,
  HintPanel,
  SolutionPanel,
} from "@logixzen/ui/components/practice-blocks";
import { PlaygroundResultPanel } from "@logixzen/ui/components/result-panel";
import { Button } from "@logixzen/ui/components/ui/button";
import { SemanticBadge } from "@logixzen/ui/components/ui/semantic-badge";
import { Skeleton } from "@logixzen/ui/components/ui/skeleton";
import { cn } from "@logixzen/ui/lib/utils";
import { SqlEditor } from "@/components/editor/SqlEditor";
import { AiActionButtons } from "@/components/learn/AiActionButtons";
import {
  useGrading,
  type GradeResult,
} from "@/features/learn/hooks/useGrading";
import { loadQuestionsCached } from "@/lib/content/clientLoaders";
import { useProgressStore } from "@/stores/useProgressStore";

interface QuestionDetailProps {
  topicId: string;
  questionId: string;
}

type DrawerTab = "output" | "tests";

export function QuestionDetailContent({
  topicId,
  questionId,
}: QuestionDetailProps): React.ReactElement {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const qs = await loadQuestionsCached(topicId);
        setQuestions(qs);
      } finally {
        setLoading(false);
      }
    })();
  }, [topicId]);

  const index = questions.findIndex((q) => q.id === questionId);
  const question = index >= 0 ? questions[index] : undefined;

  if (loading) {
    return (
      <PageShell title="Loading..." backHref={`/learn/${topicId}`} showBack>
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 p-4">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-56 w-full" />
        </div>
      </PageShell>
    );
  }

  if (!question) {
    return (
      <PageShell title="Question not found" backHref={`/learn/${topicId}`} showBack>
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="font-mono text-sm text-muted">Question not found</p>
          <Button asChild variant="outline" size="sm">
            <Link href={`/learn/${topicId}`}>
              <ArrowLeft data-icon="inline-start" />
              Back to list
            </Link>
          </Button>
        </div>
      </PageShell>
    );
  }

  return (
    <QuestionWorkspace
      key={question.id}
      question={question}
      topicQuestions={questions}
      index={index}
      topicId={topicId}
    />
  );
}

function QuestionWorkspace({
  question,
  topicQuestions,
  index,
  topicId,
}: {
  question: Question;
  topicQuestions: Question[];
  index: number;
  topicId: string;
}): React.ReactElement {
  const router = useRouter();
  const solvedMap = useProgressStore((s) => s.solvedQuestions);
  const { grade, runAnswer, isGrading } = useGrading(question);

  const [answer, setAnswer] = useState(
    question.type === "debug-query" ? question.brokenQuery : "",
  );
  const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);
  const [runResults, setRunResults] = useState<SqlResult[]>([]);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("output");
  const [drawerCollapsed, setDrawerCollapsed] = useState(true);
  const [mobilePane, setMobilePane] = useState<"prompt" | "workspace">("prompt");
  const drawerCollapsedRef = useRef(true);
  const drawerRef = usePanelRef();
  const [hintsRevealed, setHintsRevealed] = useState(0);
  const [showSolution, setShowSolution] = useState(false);
  const [aiOutput, setAiOutput] = useState<string | null>(null);

  useEffect(() => {
    useProgressStore.getState().saveLastPosition(topicId, question.id);
  }, [topicId, question.id]);

  const alreadySolved = solvedMap.has(question.id);

  const isSqlQuestion =
    question.type === "query" ||
    question.type === "debug-query" ||
    question.type === "predict-output" ||
    question.type === "dml-check";

  const expandDrawer = useCallback((): void => {
    const panel = drawerRef.current;
    if (panel?.isCollapsed()) panel.expand();
    drawerCollapsedRef.current = false;
    setDrawerCollapsed(false);
  }, [drawerRef]);

  const toggleDrawer = useCallback((): void => {
    const panel = drawerRef.current;
    if (!panel) {
      setDrawerCollapsed((prev) => !prev);
      return;
    }
    if (panel.isCollapsed()) {
      panel.expand();
      drawerCollapsedRef.current = false;
      setDrawerCollapsed(false);
    } else {
      panel.collapse();
      drawerCollapsedRef.current = true;
      setDrawerCollapsed(true);
    }
  }, [drawerRef]);

  const run = useCallback(async (): Promise<void> => {
    if (answer.trim().length === 0) return;
    expandDrawer();
    setDrawerTab("output");
    const results = await runAnswer(answer);
    setRunResults(results);
  }, [answer, runAnswer, expandDrawer]);

  const submit = useCallback(async (): Promise<void> => {
    if (answer.trim().length === 0) return;
    expandDrawer();
    setDrawerTab("tests");
    const result = await grade(answer, hintsRevealed);
    setGradeResult(result);
    if (!result.passed) return;

    const progress = useProgressStore.getState();
    const firstSolve = !progress.solvedQuestions.has(question.id);
    progress.markSolved(question.id, result.totalTimeMs, hintsRevealed);
    if (firstSolve) {
      progress.addPoints(result.pointsEarned);
    }
    progress.updateStreak();

    const updated = useProgressStore.getState();
    const unlocked = BADGE_DEFINITIONS.filter(
      (badge) =>
        !updated.badges.earned.has(badge.id) &&
        badge.condition({
          solvedQuestions: updated.solvedQuestions.size,
          streak: { currentStreak: updated.streak.currentStreak },
          totalPoints: updated.totalPoints,
        }),
    );
    unlocked.forEach((badge) => progress.earnBadge(badge.id));
  }, [question, answer, grade, hintsRevealed, expandDrawer]);

  const navigate = useCallback(
    (offset: number) => {
      const target = topicQuestions[index + offset];
      if (!target) return;
      router.push(`/learn/${topicId}/${target.id}`);
    },
    [router, topicQuestions, index, topicId],
  );

  const lastRun = runResults[runResults.length - 1] ?? null;

  const promptContent = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SemanticBadge
          variant={
            question.difficulty === "easy"
              ? "success"
              : question.difficulty === "medium"
                ? "warning"
                : "error"
          }
        >
          {question.difficulty}
        </SemanticBadge>
        <span className="numeric border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] text-muted">
          {question.points} pts
        </span>
        <span className="text-[10.5px] text-muted-dim">
          {question.tags.join(" · ")}
        </span>
      </div>

      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
        {question.description}
      </p>

      {question.type === "debug-query" ? (
        <div className="border border-error/30 bg-error/5 p-3">
          <div className="section-label mb-1 text-error">Query to fix</div>
          <pre className="overflow-x-auto font-mono text-[12px] text-foreground">
            {question.brokenQuery}
          </pre>
        </div>
      ) : null}

      {question.type === "dml-check" ? (
        <div className="border border-border bg-surface-alt p-3">
          <div className="section-label mb-1">Statement to verify</div>
          <pre className="overflow-x-auto font-mono text-[12px]">
            {question.dmlStatement}
          </pre>
          <p className="mt-1.5 text-[11px] text-muted-dim">
            Expected rows affected:{" "}
            <span className="numeric font-mono text-foreground">
              {question.expectedChanges}
            </span>
          </p>
        </div>
      ) : null}

      {question.type === "predict-output" && question.expectedOutput.length > 0 ? (
        <div className="border border-border bg-surface-alt p-3">
          <div className="section-label mb-1">Expected shape</div>
          <p className="font-mono text-[11.5px] text-muted">
            {Object.keys(question.expectedOutput[0] ?? {}).join(" · ")} —{" "}
            {question.expectedOutput.length} rows
          </p>
        </div>
      ) : null}

      <HintPanel
        hints={question.hints}
        revealed={hintsRevealed}
        onReveal={() => setHintsRevealed((value) => value + 1)}
      />

      {gradeResult?.passed === true || showSolution ? (
        <SolutionPanel
          question={question}
          open={showSolution}
          onOpen={() => setShowSolution(true)}
        />
      ) : null}

      {aiOutput !== null ? (
        <section className="border border-primary/40 bg-primary/5 p-3">
          <div className="mb-1 flex items-center gap-1.5">
            <Sparkles className="size-3 text-primary" />
            <span className="section-label">AI assistant</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => setAiOutput(null)}
            >
              Dismiss
            </Button>
          </div>
          <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-muted">
            {aiOutput}
          </p>
        </section>
      ) : null}
    </div>
  );

  const editorBar = (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3">
      <div className="flex items-center gap-2">
        <span className="section-label">
          {isSqlQuestion ? "Query editor" : "Answer"}
        </span>
        {isSqlQuestion ? (
          <span className="hidden border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-primary sm:inline-block">
            SQLITE · WASM
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <AiActionButtons
          question={question}
          studentAnswer={answer}
          hintsRevealed={hintsRevealed}
          errorMessage={
            gradeResult !== null && !gradeResult.passed
              ? (gradeResult.testCases.find((tc) => !tc.passed)?.message ??
                "Query failed")
              : null
          }
          onHint={setAiOutput}
          onExplainError={setAiOutput}
          onExplainQuery={setAiOutput}
        />
        {isSqlQuestion ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px]"
            onClick={() => void run()}
            disabled={isGrading || answer.trim().length === 0}
          >
            {isGrading ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <Play data-icon="inline-start" />
            )}
            Run
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="h-7 text-[11px]"
          onClick={() => void submit()}
          disabled={isGrading || answer.trim().length === 0}
        >
          {isGrading ? (
            <Loader2 data-icon="inline-start" className="animate-spin" />
          ) : (
            <FlaskConical data-icon="inline-start" />
          )}
          Submit
        </Button>
      </div>
    </div>
  );

  const drawerBar = (
    <div className="flex h-8 shrink-0 items-center gap-1 border-b border-border bg-surface px-2.5">
      <button
        type="button"
        onClick={toggleDrawer}
        aria-label={drawerCollapsed ? "Expand drawer" : "Collapse drawer"}
        className="flex h-6 items-center gap-1 px-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-dim hover:text-foreground"
      >
        {drawerCollapsed ? (
          <ChevronUp className="size-3.5" />
        ) : (
          <ChevronDown className="size-3.5" />
        )}
        <span>Results</span>
      </button>

      {isSqlQuestion ? (
        <button
          type="button"
          onClick={() => {
            setDrawerTab("output");
            expandDrawer();
          }}
          className={cn(
            "h-6 border px-2 text-[10.5px] transition-colors",
            drawerTab === "output" && !drawerCollapsed
              ? "border-primary/40 bg-accent text-accent-foreground"
              : "border-transparent text-muted-dim hover:text-foreground",
          )}
        >
          Query output
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => {
          setDrawerTab("tests");
          expandDrawer();
        }}
        className={cn(
          "flex h-6 items-center gap-1.5 border px-2 text-[10.5px] transition-colors",
          drawerTab === "tests" && !drawerCollapsed
            ? "border-primary/40 bg-accent text-accent-foreground"
            : "border-transparent text-muted-dim hover:text-foreground",
        )}
      >
        <span>Test cases</span>
        {gradeResult ? (
          <span
            className={cn(
              "size-1.5",
              gradeResult.passed ? "bg-success" : "bg-error",
            )}
          />
        ) : null}
      </button>
    </div>
  );

  const drawerBody = !drawerCollapsed ? (
    <div className="min-h-0 flex-1 overflow-auto">
      {drawerTab === "tests" ? (
        <div className="p-3">
          {gradeResult ? (
            <GradeReport result={gradeResult} points={question.points} />
          ) : (
            <p className="py-6 text-center text-[12px] text-muted-dim">
              Click Submit to validate against test cases.
            </p>
          )}
        </div>
      ) : (
        <PlaygroundResultPanel
          result={lastRun}
          error={lastRun?.error}
          isLoading={isGrading}
          hideHeader
          onCopy={() => undefined}
          onExportCsv={() => undefined}
          onExportJson={() => undefined}
        />
      )}
    </div>
  ) : null;

  return (
    <PageShell
      title={question.title}
      subtitle={`${index + 1}/${topicQuestions.length} · ${question.points} pts · db:${question.datasetId}`}
      backHref={`/learn/${topicId}`}
      showBack
      breadcrumbs={[
        { label: "Practice", href: "/learn" },
        {
          label: topicId.replace(/[-_]+/g, " "),
          href: `/learn/${topicId}`,
        },
        { label: question.title },
      ]}
      actions={
        <div className="flex items-center gap-1.5">
          <div className="hidden h-7 items-center gap-1.5 border border-border bg-surface-alt px-2.5 text-[10.5px] text-muted sm:flex">
            <span className="size-1.5 bg-primary" />
            <span className="font-mono font-semibold uppercase text-foreground">
              SQLite
            </span>
          </div>
          {alreadySolved ? (
            <span className="flex h-7 items-center gap-1 border border-success/40 bg-success/10 px-2 text-[10px] font-medium uppercase tracking-wider text-success">
              <CheckCircle2 className="size-3" /> Solved
            </span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px]"
            onClick={() => navigate(-1)}
            disabled={index <= 0}
          >
            <ArrowLeft data-icon="inline-start" />
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-border text-[11px]"
            onClick={() => navigate(1)}
            disabled={index >= topicQuestions.length - 1}
          >
            Next
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      }
      bodyClassName="flex flex-col overflow-hidden"
    >
      <div className="flex shrink-0 border-b border-border bg-surface-alt md:hidden">
        {(["prompt", "workspace"] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            className={cn(
              "h-9 flex-1 text-[11.5px] font-medium capitalize transition-colors",
              mobilePane === pane
                ? "border-b-2 border-primary bg-surface text-foreground"
                : "text-muted hover:text-foreground",
            )}
          >
            {pane}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:hidden">
        {mobilePane === "prompt" ? (
          <div className="flex-1 overflow-y-auto bg-surface p-4">
            {promptContent}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col bg-background">
            {editorBar}
            <div className="min-h-[180px] flex-1 bg-editor">
              {isSqlQuestion ? (
                <SqlEditor
                  value={answer}
                  onChange={(v) => setAnswer(v ?? "")}
                  onRun={() => void run()}
                />
              ) : (
                <div className="p-4">
                  <AnswerInputs
                    question={question}
                    answer={answer}
                    onChange={setAnswer}
                  />
                </div>
              )}
            </div>
            <div className="flex max-h-64 shrink-0 flex-col border-t border-border bg-surface">
              {drawerBar}
              {drawerBody}
            </div>
          </div>
        )}
      </div>

      <div className="hidden min-h-0 flex-1 md:flex">
        <Group orientation="horizontal" id="practice-split" className="h-full min-h-0">
          <Panel id="prompt" defaultSize="42%" minSize="26%" maxSize="60%">
            <div className="flex h-full min-h-0 flex-col bg-surface">
              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                {promptContent}
              </div>
            </div>
          </Panel>

          <Separator className="w-px bg-border transition-colors hover:bg-primary/60" />

          <Panel id="workspace" defaultSize="58%" minSize="38%">
            <Group
              orientation="vertical"
              id="practice-workspace-vertical"
              className="h-full min-h-0"
            >
              <Panel id="answer" minSize="25%">
                <div className="flex h-full min-h-0 flex-col bg-background">
                  {editorBar}
                  <div className="min-h-0 flex-1 overflow-auto bg-editor">
                    {isSqlQuestion ? (
                      <SqlEditor
                        value={answer}
                        onChange={(v) => setAnswer(v ?? "")}
                        onRun={() => void run()}
                      />
                    ) : (
                      <div className="h-full bg-background p-4">
                        <AnswerInputs
                          question={question}
                          answer={answer}
                          onChange={setAnswer}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </Panel>

              <Separator className="h-px bg-border transition-colors hover:bg-primary/60" />

              <Panel
                id="drawer"
                panelRef={drawerRef}
                defaultSize={32}
                minSize={130}
                maxSize="75%"
                collapsible
                collapsedSize={32}
                onResize={(size: PanelSize) => {
                  const collapsed =
                    drawerRef.current?.isCollapsed() ?? size.inPixels <= 40;
                  if (collapsed !== drawerCollapsedRef.current) {
                    drawerCollapsedRef.current = collapsed;
                    setDrawerCollapsed(collapsed);
                  }
                }}
              >
                <div className="flex h-full min-h-0 flex-col bg-surface">
                  {drawerBar}
                  {drawerBody}
                </div>
              </Panel>
            </Group>
          </Panel>
        </Group>
      </div>
    </PageShell>
  );
}
