"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Table2,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  Group,
  Panel,
  Separator,
  usePanelRef,
  type PanelSize,
} from "react-resizable-panels";
import { formatQuestionDescription } from "@logixzen/shared/content";
import type { Question } from "@/lib/packs/types";
import type { SqlResult, SqlRow, TableInfo } from "@/shared/desktop-api";
import { dialectLabel, resolveAdaptedSetupSql, resolveQuestionSql } from "@/shared/dialect-sql";
import { useIsDesktop } from "@/hooks/use-media-query";
import { usePanelCollapse } from "@/hooks/use-panel-collapse";
import { PageShell } from "@logixzen/ui/components/page-header";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  AnswerInputs,
  GradeReport,
  HintPanel,
  QuestionDescriptionPanel,
  SolutionPanel,
} from "@logixzen/ui/components/practice-blocks";
import { PlaygroundResultPanel } from "@logixzen/ui/components/result-panel";
import { TableInspector } from "@logixzen/ui/components/table-inspector";
import {
  AddonAssistantControl,
  ContextualAssistantDrawer,
} from "@/components/addons/addon-assistant-control";
import { NoEngineBanner } from "@/components/databases/no-engine-banner";
import { SemanticBadge } from "@logixzen/ui/components/ui/semantic-badge";
import {
  useGrading,
  type GradeResult,
} from "@/features/learn/hooks/useGrading";
import { BADGE_DEFINITIONS } from "@logixzen/shared/badges";
import { Button } from "@logixzen/ui/components/ui/button";
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useSqlStore } from "@/sql/useSqlStore";
import {
  findDatasetByReference,
  tablesFromDataset,
} from "@/lib/dataset-from-sql";
import { quoteIdent } from "@/lib/studio-sql";
import { exportResultHandlers } from "@/lib/save-file";
import { Markdown } from "@/components/markdown";
import { tableMapFrom } from "@/lib/sql-editor";
import { cn } from "@logixzen/ui/lib/utils";

const SqlCodeEditor = dynamic(
  () =>
    import("@/components/editor/SqlCodeEditor").then((m) => m.SqlCodeEditor),
  { ssr: false, loading: () => <LoadingSpinner /> },
);

const PROMPT_COLLAPSED_KEY = "logixzen.promptPanel.collapsed";

interface QuestionDetailProps {
  topicId: string;
  questionId: string;
}

type DrawerTab = "output" | "tests";
type PromptTab = "prompt" | "inspect";

export function QuestionDetailContent({
  topicId,
  questionId,
}: QuestionDetailProps): React.ReactElement {
  const questions = usePackStore((state) => state.questions);
  const hydrated = usePackStore((state) => state.hydrated);

  const question = useMemo<Question | null>(
    () =>
      questions.find(
        (item) =>
          item.id === questionId &&
          (item.topicId === topicId || topicId === ""),
      ) ?? null,
    [questions, questionId, topicId],
  );

  if (!hydrated) {
    return <LoadingSpinner />;
  }

  if (question === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-[13px] text-muted">Question not found</p>
        <Button asChild variant="outline" size="sm">
          <Link href={`/learn/topic?id=${topicId}`}>
            <ArrowLeft data-icon="inline-start" />
            Back to list
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <QuestionWorkspace
      key={question.id}
      question={question}
      topicId={topicId || question.topicId}
    />
  );
}

function QuestionWorkspace({
  question,
  topicId,
}: {
  question: Question;
  topicId: string;
}): React.ReactElement {
  const router = useRouter();
  const questions = usePackStore((state) => state.questions);
  const solvedMap = useProgressStore((state) => state.solvedQuestions);
  const progressHydrated = useProgressStore((state) => state.hydrated);
  const schema = useSqlStore((state) => state.schema);
  const dialect = useSqlStore((state) => state.activeDialect);
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDatasetId = useSqlStore((state) => state.activeDatasetId);
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const isInitialized = useSqlStore((state) => state.isInitialized);
  const activateDataset = useSqlStore((state) => state.activateDataset);
  const editorFontSize = useProgressStore(
    (state) => state.settings.editorFontSize,
  );
  const resultFontSize = useProgressStore(
    (state) => state.settings.resultFontSize,
  );

  const topicQuestions = useMemo(
    () => questions.filter((item) => item.topicId === topicId),
    [questions, topicId],
  );

  const isSqlQuestion =
    question.type === "query" ||
    question.type === "debug-query" ||
    question.type === "predict-output" ||
    question.type === "dml-check";

  const databases = usePackStore((state) => state.databases);
  const resolvedDataset = useMemo(
    () => findDatasetByReference(databases, question.datasetId) ?? null,
    [databases, question.datasetId],
  );
  const isTargetDbLoaded =
    engineInstalled &&
    resolvedDataset !== null &&
    isInitialized &&
    activeDatasetId === resolvedDataset.id;

  const displayTables = useMemo<TableInfo[]>(() => {
    if (isTargetDbLoaded && schema.length > 0) return schema;
    if (resolvedDataset) return tablesFromDataset(resolvedDataset);
    return [];
  }, [isTargetDbLoaded, schema, resolvedDataset]);

  const tableMap = useMemo(() => tableMapFrom(displayTables), [displayTables]);

  const index = topicQuestions.findIndex((item) => item.id === question.id);
  const { grade, isGrading, runAnswer } = useGrading(question);

  const isDesktop = useIsDesktop();
  const {
    panelRef: promptRef,
    collapsed: promptCollapsed,
    toggle: togglePrompt,
    handleResize: handlePromptResize,
  } = usePanelCollapse(PROMPT_COLLAPSED_KEY, false);
  const [promptTab, setPromptTab] = useState<PromptTab>("prompt");
  const [inspectTable, setInspectTable] = useState<string | null>(null);
  const [inspectSearch, setInspectSearch] = useState("");
  const [sampleRowsByKey, setSampleRowsByKey] = useState<Record<string, SqlRow[]>>({});
  const [loadingDb, setLoadingDb] = useState(false);
  const [loadDbError, setLoadDbError] = useState<string | null>(null);

  const [answer, setAnswer] = useState(() =>
    question.type === "debug-query" ? question.brokenQuery : "",
  );
  const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);
  const [runResults, setRunResults] = useState<SqlResult[]>([]);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("output");
  const [mobilePane, setMobilePane] = useState<"prompt" | "workspace">("prompt");
  const [drawerCollapsed, setDrawerCollapsed] = useState(true);
  const drawerCollapsedRef = useRef(true);
  const drawerRef = usePanelRef();
  const [hintsRevealed, setHintsRevealed] = useState(0);
  const [showSolution, setShowSolution] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [attemptCount, setAttemptCount] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    startedAtRef.current = Date.now();
  }, [question.id]);

  useEffect(() => {
    if (!progressHydrated) return;
    saveProgressPosition(topicId, question.id);
  }, [progressHydrated, topicId, question.id]);

  const activeInspectTable = useMemo(() => {
    if (promptTab !== "inspect" || displayTables.length === 0) return null;
    if (inspectTable && displayTables.some((t) => t.name === inspectTable)) {
      return inspectTable;
    }
    return displayTables[0]?.name ?? null;
  }, [promptTab, displayTables, inspectTable]);

  const sampleCacheKey =
    promptTab === "inspect" &&
    engineInstalled &&
    resolvedDataset !== null &&
    activeInspectTable
      ? `${resolvedDataset.id}:${dialect}:${activeInspectTable}`
      : null;

  useEffect(() => {
    if (!sampleCacheKey || !activeInspectTable || !resolvedDataset) return;
    const targetTable = displayTables.find((t) => t.name === activeInspectTable);
    if (
      !targetTable ||
      targetTable.sampleRows.length > 0 ||
      sampleCacheKey in sampleRowsByKey
    ) {
      return;
    }
    const bridge = window.logixzen?.database;
    if (!bridge) return;
    let cancelled = false;
    const ident = quoteIdent(activeInspectTable, dialect);
    const sampleSql =
      dialect === "tsql"
        ? `SELECT TOP 5 * FROM ${ident};`
        : `SELECT * FROM ${ident} LIMIT 5;`;
    const runPromise = isTargetDbLoaded
      ? bridge.execute(sampleSql)
      : bridge.isolatedRun(
          resolveAdaptedSetupSql(
            resolvedDataset.setupSql,
            resolvedDataset.dialect,
            dialect,
          ),
          sampleSql,
        );
    void runPromise
      .then((res) => {
        if (cancelled) return;
        const rows = res.at(-1)?.rows ?? [];
        setSampleRowsByKey((prev) =>
          sampleCacheKey in prev ? prev : { ...prev, [sampleCacheKey]: rows },
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    sampleCacheKey,
    activeInspectTable,
    resolvedDataset,
    displayTables,
    dialect,
    isTargetDbLoaded,
    sampleRowsByKey,
  ]);

  const inspectorTables = useMemo(() => {
    if (!sampleCacheKey || !activeInspectTable) return displayTables;
    const cached = sampleRowsByKey[sampleCacheKey];
    if (!cached) return displayTables;
    return displayTables.map((table) =>
      table.name === activeInspectTable && table.sampleRows.length === 0
        ? { ...table, sampleRows: cached }
        : table,
    );
  }, [displayTables, sampleCacheKey, activeInspectTable, sampleRowsByKey]);

  const handleLoadTargetDb = useCallback(async (): Promise<void> => {
    if (!resolvedDataset) return;
    setLoadingDb(true);
    setLoadDbError(null);
    try {
      await activateDataset(resolvedDataset.id, { reset: false });
    } catch (error) {
      setLoadDbError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingDb(false);
    }
  }, [resolvedDataset, activateDataset]);

  const openInspector = useCallback((): void => {
    if (isDesktop && promptCollapsed) togglePrompt();
    if (!isDesktop) setMobilePane("prompt");
    setPromptTab((prev) => (prev === "inspect" ? "prompt" : "inspect"));
  }, [isDesktop, promptCollapsed, togglePrompt]);

  const alreadySolved = solvedMap.has(question.id);

  const expandDrawer = useCallback((): void => {
    const panel = drawerRef.current;
    if (panel) {
      if (panel.isCollapsed()) panel.expand();
      panel.resize("45%");
    }
    drawerCollapsedRef.current = false;
    setDrawerCollapsed(false);
  }, [drawerRef]);

  const toggleDrawer = useCallback((): void => {
    const panel = drawerRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      expandDrawer();
    } else {
      panel.collapse();
      drawerCollapsedRef.current = true;
      setDrawerCollapsed(true);
    }
  }, [drawerRef, expandDrawer]);

  const run = useCallback(async (): Promise<void> => {
    if (answer.trim().length === 0) return;
    expandDrawer();
    setDrawerTab("output");
    setAttemptCount((prev) => prev + 1);
    const results = await runAnswer(answer);
    setRunResults(results);
  }, [answer, runAnswer, expandDrawer]);

  const submit = useCallback(async (): Promise<void> => {
    if (answer.trim().length === 0) return;
    expandDrawer();
    setDrawerTab("tests");
    setAttemptCount((prev) => prev + 1);
    const result = await grade(answer);
    setGradeResult(result);
    if (!result.passed) return;

    const progress = useProgressStore.getState();
    const firstSolve = !progress.solvedQuestions.has(question.id);
    const solveTimeMs =
      startedAtRef.current > 0
        ? Math.max(1, Date.now() - startedAtRef.current)
        : 0;
    progress.markSolved(question.id, solveTimeMs, hintsRevealed);
    if (firstSolve) {
      progress.addPoints(result.pointsEarned);
    }
    const streak = progress.updateStreak();

    const updated = useProgressStore.getState();
    const unlocked = BADGE_DEFINITIONS.filter(
      (badge) =>
        !updated.badges.earned.has(badge.id) &&
        badge.condition({
          solvedQuestions: updated.solvedQuestions.size,
          streak: { currentStreak: streak },
          totalPoints: updated.totalPoints,
        }),
    );
    unlocked.forEach((badge) => progress.earnBadge(badge.id));

    if (window.logixzen !== undefined && firstSolve) {
      if (unlocked[0] !== undefined) {
        void window.logixzen.notifications.badge(
          "Badge unlocked",
          unlocked[0].title,
        );
      } else if (updated.solvedQuestions.size === 1) {
        void window.logixzen.notifications.badge(
          "First solve",
          "Welcome to LogixZen",
        );
      }
      if (streak >= 3) {
        void window.logixzen.notifications.streak(streak);
      }
    }
  }, [question, answer, grade, hintsRevealed, expandDrawer]);

  const navigate = useCallback(
    (offset: number) => {
      const target = topicQuestions[index + offset];
      if (target === undefined) return;
      router.push(`/learn/practice?topic=${topicId}&q=${target.id}`);
    },
    [router, topicQuestions, index, topicId],
  );

  const lastRun = runResults[runResults.length - 1] ?? null;
  const practiceErrorMessage =
    lastRun?.error ??
    (gradeResult !== null && !gradeResult.passed
      ? (gradeResult.testCases.find((testCase) => !testCase.passed)?.message ??
        "Query failed")
      : null);

  const resultExport = useMemo(
    () => exportResultHandlers("practice-result", (msg) => setExportError(msg)),
    [],
  );

  const promptContent =
    isDesktop && promptCollapsed ? (
      <div className="flex h-full w-full flex-col items-center bg-surface py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={togglePrompt}
          title="Expand prompt panel"
          aria-label="Expand prompt panel"
          className="text-muted-dim hover:text-foreground"
        >
          <PanelLeftOpen className="size-3.5" />
        </Button>
        <span className="mt-3 select-none font-mono text-[10px] uppercase tracking-[0.2em] text-muted-dim [writing-mode:vertical-rl]">
          {promptTab === "inspect" ? "Inspect" : "Prompt"}
        </span>
      </div>
    ) : (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPromptTab("prompt")}
              className={cn(
                "h-6 border px-2 font-mono text-[10.5px] uppercase tracking-wider transition-colors",
                promptTab === "prompt"
                  ? "border-primary/40 bg-accent text-accent-foreground"
                  : "border-transparent text-muted-dim hover:text-foreground",
              )}
            >
              Prompt
            </button>
            {isSqlQuestion ? (
              <button
                type="button"
                onClick={() => setPromptTab("inspect")}
                className={cn(
                  "flex h-6 items-center gap-1 border px-2 font-mono text-[10.5px] uppercase tracking-wider transition-colors",
                  promptTab === "inspect"
                    ? "border-primary/40 bg-accent text-accent-foreground"
                    : "border-transparent text-muted-dim hover:text-foreground",
                )}
              >
                <Table2 className="size-3" />
                <span>Inspect</span>
              </button>
            ) : null}
          </div>
          {isDesktop ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={togglePrompt}
              title="Collapse prompt panel"
              aria-label="Collapse prompt panel"
              className="text-muted-dim hover:text-foreground"
            >
              <PanelLeftClose className="size-3.5" />
            </Button>
          ) : null}
        </div>

        {promptTab === "inspect" && isSqlQuestion ? (
          resolvedDataset === null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <Database className="size-5 text-muted-dim" />
              <div className="max-w-sm space-y-1">
                <p className="text-[12.5px] font-medium text-foreground">
                  Database &quot;{question.datasetId}&quot; is not installed
                </p>
                <p className="text-[11.5px] text-muted">
                  Install the matching resource pack or import its .sql file to inspect tables and rows.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button asChild size="sm" className="h-7 text-[11px]">
                  <Link href="/import/resources">Browse Resource Library</Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                  <Link href="/import">Import .sql</Link>
                </Button>
              </div>
            </div>
          ) : (
            <TableInspector
              tables={inspectorTables}
              selected={activeInspectTable}
              search={inspectSearch}
              onSearch={setInspectSearch}
              onSelect={setInspectTable}
              headerAction={
                engineInstalled && !isTargetDbLoaded ? (
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => void handleLoadTargetDb()}
                    disabled={loadingDb}
                  >
                    {loadingDb ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Database className="size-3" />
                    )}
                    Load {resolvedDataset.name}
                  </Button>
                ) : (
                  <span className="border border-success/40 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-success">
                    {isTargetDbLoaded ? "Loaded" : "Schema"}
                  </span>
                )
              }
            />
          )
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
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
                {isSqlQuestion ? (
                  <span className="border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    db: {resolvedDataset?.name ?? question.datasetId}
                  </span>
                ) : null}
              </div>

              <QuestionDescriptionPanel
                description={question.description}
                renderMarkdown={(text) => <Markdown text={text} />}
              />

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
                  <div className="section-label mb-1">Write &amp; verify DML</div>
                  <p className="text-[11.5px] text-muted">
                    Write the SQL statement in the editor and submit to test row changes and resulting database state.
                  </p>
                  <p className="mt-1.5 text-[11px] text-muted-dim">
                    Expected rows affected:{" "}
                    <span className="numeric font-mono text-foreground">
                      {question.expectedChanges}
                    </span>
                  </p>
                </div>
              ) : null}

              {question.type === "predict-output" &&
              question.expectedOutput.length > 0 ? (
                <div className="border border-border bg-surface-alt p-3">
                  <div className="section-label mb-1">Expected shape</div>
                  <p className="font-mono text-[11.5px] text-muted">
                    {Object.keys(question.expectedOutput[0]).join(" · ")} —{" "}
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
                  question={{
                    explanation: question.explanation,
                    solutionSql:
                      question.type === "dml-check"
                        ? resolveQuestionSql(
                            question.dmlStatement,
                            question.dialects,
                            dialect,
                          )
                        : "solutionSql" in question && question.solutionSql
                          ? resolveQuestionSql(
                              question.solutionSql,
                              question.dialects,
                              dialect,
                            )
                          : undefined,
                  }}
                  open={showSolution}
                  onOpen={() => setShowSolution(true)}
                  renderMarkdown={(text) => <Markdown text={text} />}
                />
              ) : null}
            </div>
          </div>
        )}
      </div>
    );

  const dbMissing = isSqlQuestion && resolvedDataset === null;
  const dbNeedsLoad =
    isSqlQuestion &&
    engineInstalled &&
    resolvedDataset !== null &&
    !isTargetDbLoaded;

  const workspaceContent = (
    <Group orientation="vertical" id="practice-workspace-vertical">
      <Panel id="answer" minSize="25%">
        <div className="flex h-full min-h-0 flex-col bg-background">
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3">
            <div className="flex items-center gap-2">
              <span className="section-label">
                {isSqlQuestion ? "Query editor" : "Answer"}
              </span>
              {isSqlQuestion ? (
                <span className="hidden border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-primary sm:inline">
                  {dialectLabel(dialect)} · {activeEngineName}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              {isSqlQuestion ? (
                <Button
                  type="button"
                  variant={promptTab === "inspect" && !promptCollapsed ? "secondary" : "outline"}
                  size="sm"
                  className="h-7 border-border text-[11px]"
                  onClick={openInspector}
                >
                  <Table2 data-icon="inline-start" />
                  Inspect
                </Button>
              ) : null}
              <AddonAssistantControl
                open={assistantOpen}
                onToggle={() => setAssistantOpen((prev) => !prev)}
              />
              {isSqlQuestion ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 border-border text-[11px]"
                  onClick={() => void run()}
                  disabled={isGrading || dbMissing || answer.trim().length === 0}
                >
                  {isGrading ? (
                    <Loader2
                      data-icon="inline-start"
                      className="animate-spin"
                    />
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
                disabled={isGrading || dbMissing || answer.trim().length === 0}
              >
                {isGrading ? (
                  <Loader2
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <CheckCheck data-icon="inline-start" />
                )}
                Submit
              </Button>
            </div>
          </div>

          {dbMissing ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/40 bg-warning/10 px-3 py-1.5 text-[11.5px]">
              <span className="text-foreground">
                Database <span className="font-mono font-semibold">{question.datasetId}</span> is required for this question.
              </span>
              <div className="flex items-center gap-1.5">
                <Button asChild variant="outline" size="xs">
                  <Link href="/import/resources">Browse Resource Library</Link>
                </Button>
                <Button asChild variant="outline" size="xs">
                  <Link href="/import">Import .sql</Link>
                </Button>
              </div>
            </div>
          ) : dbNeedsLoad && resolvedDataset ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-alt px-3 py-1.5 text-[11.5px]">
              <div className="min-w-0">
                <span className="text-muted">
                  Target DB <span className="font-mono font-semibold text-foreground">{resolvedDataset.name}</span> is not active on {activeEngineName}
                  {activeDatasetId ? ` (active: ${activeDatasetId})` : ""}.
                </span>
                {loadDbError ? (
                  <span className="ml-2 font-mono text-[10.5px] text-error">{loadDbError}</span>
                ) : null}
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void handleLoadTargetDb()}
                disabled={loadingDb}
              >
                {loadingDb ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Database className="size-3" />
                )}
                Load {resolvedDataset.name}
              </Button>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-auto">
            {isSqlQuestion ? (
              <SqlCodeEditor
                value={answer}
                onChange={setAnswer}
                onRun={() => void run()}
                onSubmit={() => void submit()}
                fontSize={editorFontSize}
                dialect={dialect}
                tables={tableMap}
                placeholder={`Write your ${dialectLabel(dialect)} solution…`}
                minHeight="100%"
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
        </div>
      </Panel>

      <Separator className="h-px bg-border transition-colors hover:bg-primary/60" />

      <Panel
        id="drawer"
        panelRef={drawerRef}
        defaultSize="32px"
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

          {!drawerCollapsed ? (
            <div className="min-h-0 flex-1 overflow-auto">
              {drawerTab === "tests" ? (
                <div className="p-3">
                  {gradeResult ? (
                    <GradeReport
                      result={gradeResult}
                      points={question.points}
                    />
                  ) : (
                    <p className="py-6 text-center text-[12px] text-muted-dim">
                      Click Submit to validate against test cases.
                    </p>
                  )}
                </div>
              ) : (
                <PlaygroundResultPanel
                  result={lastRun}
                  error={exportError ?? lastRun?.error}
                  fontSize={resultFontSize}
                  onCopy={(item) => {
                    setExportError(null);
                    resultExport.onCopy(item);
                  }}
                  onExportCsv={(item) => {
                    setExportError(null);
                    resultExport.onExportCsv(item);
                  }}
                  onExportJson={(item) => {
                    setExportError(null);
                    resultExport.onExportJson(item);
                  }}
                />
              )}
            </div>
          ) : null}
        </div>
      </Panel>
    </Group>
  );

  return (
    <PageShell
      title={question.title}
      subtitle={`${index + 1}/${topicQuestions.length} · ${question.points} pts · db:${question.datasetId}`}
      showBack
      breadcrumbs={[
        { label: "Practice", href: "/learn" },
        {
          label: topicId.replace(/[-_]+/g, " "),
          href: `/learn/topic?id=${topicId}`,
        },
        { label: question.title },
      ]}
      actions={
        <div className="flex items-center gap-1.5">
          <Link
            href="/engines"
            className="flex h-7 items-center gap-1.5 border border-border bg-surface-alt px-2.5 text-[10.5px] text-muted transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <span className="size-1.5 bg-primary" />
            <span className="font-mono font-semibold uppercase text-foreground">
              {dialectLabel(dialect)}
            </span>
          </Link>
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
      bodyClassName="overflow-hidden"
    >
      <div className="flex h-full min-h-0 flex-col">
        {isSqlQuestion ? <NoEngineBanner /> : null}
        {!isDesktop ? (
          <div className="flex shrink-0 border-b border-border bg-surface-alt">
            {(["prompt", "workspace"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMobilePane(tab)}
                className={cn(
                  "flex-1 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors",
                  mobilePane === tab
                    ? "border-b-2 border-b-primary bg-surface font-semibold text-foreground"
                    : "text-muted-dim hover:text-foreground",
                )}
              >
                {tab === "prompt"
                  ? "Prompt"
                  : isSqlQuestion
                    ? "Editor & Results"
                    : "Answer & Tests"}
              </button>
            ))}
          </div>
        ) : null}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {!isDesktop ? (
            <div className="min-h-0 min-w-0 flex-1">
              {mobilePane === "prompt" ? promptContent : workspaceContent}
            </div>
          ) : (
            <Group
              orientation="horizontal"
              id="practice-split"
              className="min-h-0 min-w-0 flex-1"
            >
              <Panel
                id="prompt"
                panelRef={promptRef}
                defaultSize="42%"
                minSize="24%"
                maxSize="60%"
                collapsible
                collapsedSize={32}
                onResize={handlePromptResize}
              >
                {promptContent}
              </Panel>
              <Separator className="w-px bg-border transition-colors hover:bg-primary/60" />
              <Panel id="workspace" defaultSize="58%" minSize="38%">
                {workspaceContent}
              </Panel>
            </Group>
          )}
          <ContextualAssistantDrawer
            context={{
              page: "practice",
              open: assistantOpen,
              onClose: () => setAssistantOpen(false),
              dialect,
              engineName: activeEngineName,
              databaseName: activeDatasetId ?? question.datasetId,
              getSchemaSummary: () => schema,
              applySql: (nextSql, mode = "replace") => {
                setAnswer((prev) =>
                  mode === "insert" && prev.trim()
                    ? `${prev.trimEnd()}\n\n${nextSql}`
                    : nextSql,
                );
              },
              runSqlInWorkspace: (nextSql) => {
                setAnswer(nextSql);
                expandDrawer();
                setDrawerTab("output");
                setAttemptCount((prev) => prev + 1);
                void runAnswer(nextSql).then(setRunResults);
              },
              practice: {
                question: {
                  id: question.id,
                  topicId: question.topicId,
                  title: question.title,
                  type: question.type,
                  difficulty: question.difficulty,
                  description: formatQuestionDescription(question.description),
                  datasetId: question.datasetId,
                  hints: question.hints,
                  points: question.points,
                },
                answer,
                errorMessage: practiceErrorMessage,
                hintsRevealed,
                attemptCount,
              },
            }}
          />
        </div>
      </div>
    </PageShell>
  );
}

function saveProgressPosition(topicId: string, questionId: string): void {
  useProgressStore.getState().saveLastPosition(topicId, questionId);
}
