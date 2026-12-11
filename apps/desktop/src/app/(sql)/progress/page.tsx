"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Download,
  Eye,
  Flame,
  Lock,
  Target,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { LoadingState } from "@logixzen/ui/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { BADGE_DEFINITIONS } from "@logixzen/shared/badges";
import { StatTile } from "@logixzen/ui/components/stat-tile";
import { useProgressStore } from "@/stores/useProgressStore";
import { usePackStore } from "@/stores/usePackStore";
import { saveTextFile } from "@/lib/save-file";
import { dateKey } from "@logixzen/shared/utils";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

export default function ProgressPage(): React.ReactElement {
  const solvedQuestions = useProgressStore((state) => state.solvedQuestions);
  const revealedSolutions = useProgressStore((state) => state.revealedSolutions);
  const attemptedQuestions = useProgressStore((state) => state.attemptedQuestions);
  const totalPoints = useProgressStore((state) => state.totalPoints);
  const streak = useProgressStore((state) => state.streak);
  const activity = useProgressStore((state) => state.activity);
  const badges = useProgressStore((state) => state.badges);
  const exportProgress = useProgressStore((state) => state.exportProgress);
  const resetProgress = useProgressStore((state) => state.resetProgress);
  const questions = usePackStore((state) => state.questions);
  const topics = usePackStore((state) => state.topics);
  const hydrated = usePackStore((state) => state.hydrated);
  const [exportError, setExportError] = useState<string | null>(null);

  const questionTotal = questions.length;
  const solved = solvedQuestions.size;
  const completion =
    questionTotal === 0 ? 0 : Math.round((solved / questionTotal) * 100);
  const bestTime = useMemo(() => {
    let best = Number.POSITIVE_INFINITY;
    for (const entry of solvedQuestions.values())
      best = Math.min(best, entry.bestTimeMs);
    return Number.isFinite(best) ? best : null;
  }, [solvedQuestions]);

  const progressBreakdown = useMemo(() => {
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const topicTitleById = new Map(topics.map((t) => [t.id, t.title]));

    let assistedSolved = 0;
    for (const entry of solvedQuestions.values()) {
      if (entry.assisted) assistedSolved += 1;
    }
    const independentSolved = Math.max(0, solved - assistedSolved);

    const revealedList: Array<{
      id: string;
      title: string;
      topicId: string;
      topicTitle: string;
      difficulty: string;
      penaltyPoints: number;
      attempts: number;
      timestamp: number;
      hasQuestion: boolean;
    }> = [];
    let activePenalty = 0;
    for (const [questionId, record] of revealedSolutions.entries()) {
      if (solvedQuestions.has(questionId)) continue;
      const question = questionById.get(questionId);
      const attempt = attemptedQuestions.get(questionId);
      activePenalty += record.penaltyPoints;
      revealedList.push({
        id: questionId,
        title: question?.title ?? questionId,
        topicId: question?.topicId ?? "",
        topicTitle: question
          ? (topicTitleById.get(question.topicId) ??
            question.topicId.replace(/[-_]+/g, " "))
          : "Pack item",
        difficulty: question?.difficulty ?? "unknown",
        penaltyPoints: record.penaltyPoints,
        attempts: attempt?.attempts ?? 0,
        timestamp: record.timestamp,
        hasQuestion: Boolean(question),
      });
    }
    revealedList.sort((a, b) => b.timestamp - a.timestamp);

    const failedList: Array<{
      id: string;
      title: string;
      topicId: string;
      topicTitle: string;
      difficulty: string;
      points: number;
      attempts: number;
      timestamp: number;
      hasQuestion: boolean;
    }> = [];
    for (const [questionId, attempt] of attemptedQuestions.entries()) {
      if (solvedQuestions.has(questionId) || revealedSolutions.has(questionId))
        continue;
      const question = questionById.get(questionId);
      failedList.push({
        id: questionId,
        title: question?.title ?? questionId,
        topicId: question?.topicId ?? "",
        topicTitle: question
          ? (topicTitleById.get(question.topicId) ??
            question.topicId.replace(/[-_]+/g, " "))
          : "Pack item",
        difficulty: question?.difficulty ?? "unknown",
        points: question?.points ?? 0,
        attempts: attempt.attempts,
        timestamp: attempt.timestamp,
        hasQuestion: Boolean(question),
      });
    }
    failedList.sort((a, b) => b.timestamp - a.timestamp);

    const unattemptedByTopic = new Map<
      string,
      { topicId: string; title: string; count: number }
    >();
    let unattemptedCount = 0;
    for (const question of questions) {
      if (
        solvedQuestions.has(question.id) ||
        revealedSolutions.has(question.id) ||
        attemptedQuestions.has(question.id)
      ) {
        continue;
      }
      unattemptedCount += 1;
      const existing = unattemptedByTopic.get(question.topicId);
      if (existing) {
        existing.count += 1;
      } else {
        unattemptedByTopic.set(question.topicId, {
          topicId: question.topicId,
          title:
            topicTitleById.get(question.topicId) ??
            question.topicId.replace(/[-_]+/g, " "),
          count: 1,
        });
      }
    }

    return {
      independentSolved,
      assistedSolved,
      revealedList,
      failedList,
      activePenalty,
      netScore: totalPoints - activePenalty,
      unsolvedCount: Math.max(0, questionTotal - solved),
      unattemptedCount,
      unattemptedTopics: Array.from(unattemptedByTopic.values()).sort(
        (a, b) => b.count - a.count,
      ),
    };
  }, [
    questions,
    topics,
    solvedQuestions,
    revealedSolutions,
    attemptedQuestions,
    solved,
    totalPoints,
    questionTotal,
  ]);

  const todayKey = dateKey();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = dateKey(yesterday);
  const liveStreak =
    streak.lastActiveDate === todayKey ||
    streak.lastActiveDate === yesterdayKey
      ? streak.currentStreak
      : 0;

  const calendar = useMemo(() => buildMonthlyCalendar(activity), [activity]);
  const activeDays = calendar.activeDays;

  if (!hydrated) {
    return <LoadingState />;
  }

  const exportFile = async (): Promise<void> => {
    setExportError(null);
    try {
      await saveTextFile(
        "logixzen-progress.json",
        exportProgress(),
        [{ name: "JSON", extensions: ["json"] }],
      );
    } catch (error) {
      setExportError(`Export failed: ${errorMessage(error)}`);
    }
  };

  return (
    <PageShell
      title="Progress"
      subtitle={`${solved}/${questionTotal || "—"} solved · ${progressBreakdown.netScore} net pts${progressBreakdown.activePenalty > 0 ? ` (−${progressBreakdown.activePenalty} penalty)` : ""}`}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => void exportFile()}>
            <Download data-icon="inline-start" />
            Export
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
              >
                Reset
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset all progress?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently deletes solved history, points, streaks and
                  badges on this machine.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => resetProgress()}
                >
                  Reset everything
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      }
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4">
        {exportError ? (
          <div className="border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-[11.5px] text-destructive">
            {exportError}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile
            label="Completion"
            value={`${completion}%`}
            hint={
              questionTotal > 0
                ? progressBreakdown.assistedSolved > 0
                  ? `${progressBreakdown.independentSolved} clean · ${progressBreakdown.assistedSolved} assisted`
                  : `${solved} of ${questionTotal} questions`
                : "No pack installed"
            }
            icon={<Target className="size-3.5" />}
            accent
          />
          <StatTile
            label="Net score"
            value={`${progressBreakdown.netScore} pts`}
            hint={
              progressBreakdown.activePenalty > 0
                ? `${totalPoints} earned − ${progressBreakdown.activePenalty} penalty`
                : `${totalPoints} earned · best ${formatSolveDuration(bestTime)}`
            }
            icon={<TrendingUp className="size-3.5" />}
            tone={progressBreakdown.netScore < 0 ? "error" : "default"}
          />
          <StatTile
            label="Unsolved deficit"
            value={
              progressBreakdown.activePenalty > 0
                ? `−${progressBreakdown.activePenalty} pts`
                : String(progressBreakdown.unsolvedCount)
            }
            hint={
              progressBreakdown.revealedList.length > 0 ||
              progressBreakdown.failedList.length > 0
                ? `${progressBreakdown.revealedList.length} solution viewed · ${progressBreakdown.failedList.length} failing`
                : `${progressBreakdown.unattemptedCount} unattempted · 0 penalties`
            }
            icon={<TrendingDown className="size-3.5" />}
            tone={
              progressBreakdown.activePenalty > 0 ||
              progressBreakdown.failedList.length > 0
                ? "error"
                : "default"
            }
          />
          <StatTile
            label="Current streak"
            value={`${liveStreak}d`}
            hint={`longest ${streak.longestStreak}d · best ${formatSolveDuration(bestTime)}`}
            icon={<Flame className="size-3.5" />}
          />
        </div>

        <section className="border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={cn(
                  "size-3.5",
                  progressBreakdown.activePenalty > 0 ||
                    progressBreakdown.failedList.length > 0
                    ? "text-error"
                    : "text-muted-dim",
                )}
              />
              <span className="section-label">
                Unsolved Questions · Negative Impact
              </span>
            </div>
            <span
              className={cn(
                "numeric font-mono text-[10.5px]",
                progressBreakdown.activePenalty > 0
                  ? "font-semibold text-error"
                  : "text-muted-dim",
              )}
            >
              {progressBreakdown.unsolvedCount} unsolved ·{" "}
              {progressBreakdown.activePenalty > 0
                ? `−${progressBreakdown.activePenalty} pts active penalty`
                : "0 active penalty"}
            </span>
          </div>

          {progressBreakdown.revealedList.length === 0 &&
          progressBreakdown.failedList.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-[11.5px] text-muted-dim">
              <span>
                {progressBreakdown.unsolvedCount === 0
                  ? "All installed questions are solved with zero negative penalties."
                  : `${progressBreakdown.unattemptedCount} unattempted questions across ${progressBreakdown.unattemptedTopics.length} topic${progressBreakdown.unattemptedTopics.length === 1 ? "" : "s"}. Unlocking a solution before solving deducts points here.`}
              </span>
              {progressBreakdown.unsolvedCount > 0 ? (
                <Link
                  href="/learn"
                  className="inline-flex items-center gap-1 font-mono text-[10.5px] text-primary hover:underline"
                >
                  Open practice
                  <ArrowRight className="size-3" />
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {progressBreakdown.revealedList.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between border-b border-border bg-error/5 px-3 py-1.5">
                    <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-error">
                      <Eye className="size-3" />
                      Solution viewed · Unsolved ({progressBreakdown.revealedList.length})
                    </span>
                    <span className="numeric font-mono text-[10px] font-semibold text-error">
                      −{progressBreakdown.activePenalty} pts
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {progressBreakdown.revealedList.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12px] font-medium text-foreground">
                            {item.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-dim">
                            <span>{item.topicTitle}</span>
                            <span className="uppercase">{item.difficulty}</span>
                            {item.attempts > 0 ? (
                              <span>
                                {item.attempts} failed attempt
                                {item.attempts === 1 ? "" : "s"}
                              </span>
                            ) : (
                              <span>viewed before attempt</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="numeric border border-error/40 bg-error/10 px-1.5 py-px font-mono text-[10px] font-semibold text-error">
                            −{item.penaltyPoints} pts
                          </span>
                          {item.hasQuestion ? (
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[10.5px]"
                            >
                              <Link
                                href={`/learn/practice?topic=${item.topicId}&q=${item.id}`}
                              >
                                Solve
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {progressBreakdown.failedList.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between border-b border-border bg-warning/5 px-3 py-1.5">
                    <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-warning">
                      <XCircle className="size-3" />
                      Attempted · Failing ({progressBreakdown.failedList.length})
                    </span>
                    <span className="font-mono text-[10px] text-muted-dim">
                      Unsolved · 0 pts earned
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {progressBreakdown.failedList.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12px] font-medium text-foreground">
                            {item.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-dim">
                            <span>{item.topicTitle}</span>
                            <span className="uppercase">{item.difficulty}</span>
                            <span className="text-warning">
                              {item.attempts} failed attempt
                              {item.attempts === 1 ? "" : "s"}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="numeric border border-warning/40 bg-warning/10 px-1.5 py-px font-mono text-[10px] text-warning">
                            unsolved · {item.points} pts locked
                          </span>
                          {item.hasQuestion ? (
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[10.5px]"
                            >
                              <Link
                                href={`/learn/practice?topic=${item.topicId}&q=${item.id}`}
                              >
                                Retry
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {progressBreakdown.unattemptedTopics.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-surface-alt/40 px-3 py-2 font-mono text-[10px] text-muted-dim">
              <span>Unattempted ({progressBreakdown.unattemptedCount}):</span>
              {progressBreakdown.unattemptedTopics.slice(0, 6).map((topic) => (
                <Link
                  key={topic.topicId}
                  href={`/learn/topic?id=${topic.topicId}`}
                  className="hover:text-foreground hover:underline"
                >
                  {topic.title} ({topic.count})
                </Link>
              ))}
              {progressBreakdown.unattemptedTopics.length > 6 ? (
                <span>
                  +{progressBreakdown.unattemptedTopics.length - 6} more topics
                </span>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
            <span className="section-label">
              {calendar.totalCount}{" "}
              {calendar.totalCount === 1 ? "solve" : "solves"} in the last year
            </span>
            <span className="numeric text-[10.5px] text-muted-dim">
              {activeDays} active days · {streak.longestStreak}d longest streak
            </span>
          </div>
          <div className="overflow-x-auto px-4 py-3.5">
            <MonthlyHeatmap months={calendar.months} />
          </div>
          <div className="flex items-center justify-end gap-1.5 border-t border-border px-3 py-2 text-[9.5px] text-muted-dim">
            <span>Less</span>
            <span className="size-[11px] border border-border/60 bg-surface-alt" />
            <span className="size-[11px] bg-primary/25" />
            <span className="size-[11px] bg-primary/50" />
            <span className="size-[11px] bg-primary/75" />
            <span className="size-[11px] bg-primary" />
            <span>More</span>
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="size-3.5 text-warning" />
              <span className="section-label">Badges</span>
            </div>
            <span className="numeric text-[10.5px] text-muted-dim">
              {badges.earned.size}/{BADGE_DEFINITIONS.length} earned
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {BADGE_DEFINITIONS.map((badge) => {
              const earned = badges.earned.has(badge.id);
              return (
                <div
                  key={badge.id}
                  className={cn(
                    "flex flex-col items-center gap-1.5 border p-3 text-center transition-colors",
                    earned
                      ? "border-warning/40 bg-warning/5"
                      : "border-border bg-surface-alt/50",
                  )}
                >
                  {earned ? (
                    <Award className="size-5 text-warning" />
                  ) : (
                    <Lock className="size-5 text-muted-dim" />
                  )}
                  <span className="text-[11.5px] font-semibold">
                    {badge.title}
                  </span>
                  <span className="text-[10px] leading-tight text-muted-dim">
                    {badge.description}
                  </span>
                  {earned ? (
                    <span className="numeric text-[9px] text-muted-dim">
                      {new Date(
                        badges.earned.get(badge.id)?.timestamp ?? 0,
                      ).toLocaleDateString()}
                    </span>
                  ) : (
                    <span className="text-[9px] uppercase tracking-wider text-muted-dim">
                      locked
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </PageShell>
  );
}

interface HeatmapCell {
  date: string;
  count: number;
  level: number;
  future: boolean;
}

interface MonthBlock {
  key: string;
  label: string;
  isCurrentMonth: boolean;
  columns: Array<Array<HeatmapCell | null>>;
}

function MonthlyHeatmap({
  months,
}: {
  months: MonthBlock[];
}): React.ReactElement {
  return (
    <div className="flex w-full min-w-fit items-start justify-between gap-2.5">
      {months.map((month) => (
        <div
          key={month.key}
          className="flex flex-col items-center gap-2"
        >
          <div className="flex gap-[2px]">
            {month.columns.map((column, colIndex) => (
              <div key={colIndex} className="flex flex-col gap-[2px]">
                {column.map((cell, rowIndex) => {
                  if (cell === null) {
                    return (
                      <span
                        key={`pad-${colIndex}-${rowIndex}`}
                        aria-hidden="true"
                        className="block size-[11px]"
                      />
                    );
                  }

                  if (cell.future) {
                    return (
                      <span
                        key={cell.date}
                        aria-label={`${cell.date} upcoming`}
                        className="block size-[11px] border border-border/25 bg-surface-alt/30"
                      />
                    );
                  }

                  const trigger = (
                    <button
                      type="button"
                      aria-label={`${cell.count} ${cell.count === 1 ? "solve" : "solves"} on ${cell.date}`}
                      className={cn(
                        "block size-[11px] border transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
                        cell.level === 0
                          ? "border-border/70 bg-surface-alt hover:border-primary/50"
                          : cn(
                              "border-transparent hover:border-foreground/40",
                              cell.level === 1 && "bg-primary/25",
                              cell.level === 2 && "bg-primary/50",
                              cell.level === 3 && "bg-primary/75",
                              cell.level === 4 && "bg-primary",
                            ),
                      )}
                    />
                  );

                  return (
                    <Tooltip key={cell.date}>
                      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
                      <TooltipContent className="font-mono text-[10.5px]">
                        {cell.count} {cell.count === 1 ? "solve" : "solves"} on{" "}
                        {cell.date}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            ))}
          </div>
          <span
            className={cn(
              "font-mono text-[10px] leading-none",
              month.isCurrentMonth
                ? "font-semibold text-foreground"
                : "text-muted-dim",
            )}
          >
            {month.label}
          </span>
        </div>
      ))}
    </div>
  );
}

function buildMonthlyCalendar(activity: Map<string, number>): {
  months: MonthBlock[];
  totalCount: number;
  activeDays: number;
} {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const months: MonthBlock[] = [];
  let totalCount = 0;
  let activeDays = 0;

  for (let offset = 11; offset >= 0; offset -= 1) {
    const monthStart = new Date(
      today.getFullYear(),
      today.getMonth() - offset,
      1,
    );
    const year = monthStart.getFullYear();
    const month = monthStart.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const columnsCount = Math.ceil(daysInMonth / 7);
    const columns: Array<Array<HeatmapCell | null>> = [];

    for (let col = 0; col < columnsCount; col += 1) {
      const column: Array<HeatmapCell | null> = [];
      for (let row = 0; row < 7; row += 1) {
        const dayNumber = col * 7 + row + 1;
        if (dayNumber > daysInMonth) {
          column.push(null);
          continue;
        }
        const date = new Date(year, month, dayNumber);
        const future = date.getTime() > today.getTime();
        const key = dateKey(date);
        const count = future ? 0 : (activity.get(key) ?? 0);
        if (!future && count > 0) {
          totalCount += count;
          activeDays += 1;
        }
        const level =
          count === 0 ? 0 : count < 2 ? 1 : count < 4 ? 2 : count < 8 ? 3 : 4;
        column.push({ date: key, count, level, future });
      }
      columns.push(column);
    }

    const shortMonth = monthStart.toLocaleString("en-US", { month: "short" });
    const label =
      month === 0 || offset === 11
        ? `${shortMonth} '${String(year).slice(-2)}`
        : shortMonth;

    months.push({
      key: `${year}-${String(month + 1).padStart(2, "0")}`,
      label,
      isCurrentMonth: offset === 0,
      columns,
    });
  }

  return { months, totalCount, activeDays };
}

function formatSolveDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}
