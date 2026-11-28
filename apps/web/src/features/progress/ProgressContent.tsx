"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Download,
  Flame,
  Lock,
  Target,
  TrendingUp,
  Trophy,
  Upload,
} from "lucide-react";
import { BADGE_DEFINITIONS } from "@logixzen/shared/badges";
import { PageShell } from "@logixzen/ui/components/page-header";
import { StatTile } from "@logixzen/ui/components/stat-tile";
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
import { cn } from "@logixzen/ui/lib/utils";
import { ImportDialog } from "@/components/import/ImportDialog";
import { loadAllTopicsCatalog } from "@/lib/content/clientLoaders";
import { useProgressStore } from "@/stores/useProgressStore";

export function ProgressContent(): React.ReactElement {
  const totalPoints = useProgressStore((s) => s.totalPoints);
  const streak = useProgressStore((s) => s.streak);
  const solvedQuestions = useProgressStore((s) => s.solvedQuestions);
  const badges = useProgressStore((s) => s.badges);
  const exportProgress = useProgressStore((s) => s.exportProgress);
  const resetProgress = useProgressStore((s) => s.resetProgress);

  const [importOpen, setImportOpen] = useState(false);
  const [totalQuestions, setTotalQuestions] = useState(0);

  useEffect(() => {
    void (async () => {
      const catalog = await loadAllTopicsCatalog();
      const total = Object.values(catalog.questionsByTopic).reduce(
        (sum, qs) => sum + qs.length,
        0,
      );
      setTotalQuestions(total);
    })();
  }, []);

  const bestTime = useMemo(() => {
    let best = Number.POSITIVE_INFINITY;
    for (const entry of solvedQuestions.values()) {
      best = Math.min(best, entry.bestTimeMs);
    }
    return Number.isFinite(best) ? best : null;
  }, [solvedQuestions]);

  const handleExport = (): void => {
    const data = exportProgress();
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `logixzen-progress-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const solved = solvedQuestions.size;
  const completionPct =
    totalQuestions === 0
      ? 0
      : Math.min(100, Math.round((solved / totalQuestions) * 100));

  return (
    <PageShell
      title="Progress"
      subtitle={`${solved}/${totalQuestions || "—"} solved · ${totalPoints} points`}
      actions={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={handleExport}>
            <Download data-icon="inline-start" />
            Export
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setImportOpen(true)}
          >
            <Upload data-icon="inline-start" />
            Import
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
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
                  badges on this browser.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={resetProgress}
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
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile
            label="Completion"
            value={`${completionPct}%`}
            hint={totalQuestions > 0 ? `of ${totalQuestions} questions` : undefined}
            icon={<Target className="size-3.5" />}
            accent
          />
          <StatTile
            label="Solved"
            value={String(solved)}
            hint={`${totalPoints} points earned`}
            icon={<TrendingUp className="size-3.5" />}
          />
          <StatTile
            label="Current streak"
            value={`${streak.currentStreak}d`}
            hint={`longest ${streak.longestStreak}d`}
            icon={<Flame className="size-3.5" />}
          />
          <StatTile
            label="Best time"
            value={bestTime === null ? "—" : `${(bestTime / 1000).toFixed(1)}s`}
            hint="fastest solve"
            icon={<Trophy className="size-3.5" />}
          />
        </div>

        <div className="border border-border bg-surface px-3 py-2.5">
          <div className="flex items-center justify-between text-[10px] text-muted-dim">
            <span className="section-label">Completion</span>
            <span className="numeric">
              {solved}/{totalQuestions > 0 ? totalQuestions : "—"}
            </span>
          </div>
          <div className="mt-1.5 h-1 w-full bg-surface-alt">
            <div
              className="h-full bg-primary transition-[width] duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>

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

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </PageShell>
  );
}
