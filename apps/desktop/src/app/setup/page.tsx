"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { EnvironmentSummary } from "@/components/app-shell/environment-summary";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { JobProgressBar, JobStageList } from "@/components/jobs/job-stages";
import {
  EngineDetails,
  REQUIREMENT_LABELS,
  ReviewRow,
  StepBar,
  downloadBytesFor,
  installedBytesFor,
  methodLabel,
  statusLabel,
} from "@/components/setup/setup-parts";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";
import { Checkbox } from "@logixzen/ui/components/ui/checkbox";
import { StatusChip, StatusDot } from "@logixzen/ui/components/ui/status-chip";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { useSetupWizard } from "@/features/setup/useSetupWizard";
import { formatBytes } from "@/shared/format";
import { cn } from "@logixzen/ui/lib/utils";

export default function SetupPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <SetupContent />
    </Suspense>
  );
}

function SetupContent(): React.ReactElement {
  const searchParams = useSearchParams();
  const engineParam =
    searchParams.get("engine") ?? searchParams.get("preselect");
  const {
    directEngineMode,
    step,
    setStep,
    snapshot,
    installations,
    selectedId,
    licenseAccepted,
    setLicenseAccepted,
    loading,
    error,
    job,
    jobId,
    activity,
    percent,
    verification,
    installedName,
    available,
    installed,
    selected,
    requiresLicense,
    canContinue,
    canInstall,
    load,
    selectEngine,
    runUse,
    runInstall,
    cancelActiveJob,
    confirmIrreversibleCancel,
    resetToSelect,
    goBackFromReview,
  } = useSetupWizard(engineParam);

  return (
    <PageShell
      title="Engine setup"
      subtitle="Choose and install the SQL engines you want to use"
      showBack
      breadcrumbs={[{ label: "Engines", href: "/engines" }, { label: "Setup" }]}
    >
      <div className="mx-auto w-full max-w-4xl px-4 py-4 text-[12px]">
        <StepBar step={step} />

        <div className="mt-3">
          <EnvironmentSummary
            snapshot={snapshot}
            onRefresh={load}
            loading={loading}
          />
        </div>

        {error !== null ? (
          <Alert variant="destructive" className="mt-3">
            <AlertCircle className="size-3.5" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {step === "select" ? (
          <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_320px]">
            <div className="flex flex-col gap-3">
              {installed.length > 0 ? (
                <section className="border border-border bg-surface">
                  <header className="flex h-8 items-center border-b border-border px-3">
                    <span className="section-label">Installed</span>
                  </header>
                  <div className="divide-y divide-border">
                    {installed.map((offer) => {
                      const record = installations.find(
                        (item) => item.optionId === offer.entry.id,
                      );
                      const status = statusLabel(record);
                      return (
                        <div
                          key={offer.entry.id}
                          className="flex items-center justify-between gap-3 px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Database className="size-3.5 shrink-0 text-primary" />
                            <span className="truncate font-medium">
                              {offer.entry.displayName}
                            </span>
                            <StatusChip tone={status.tone}>
                              {status.label}
                            </StatusChip>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Button
                              asChild
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px] text-muted-dim hover:text-foreground"
                            >
                              <Link href="/engines">Manage</Link>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 border-border px-2 text-[11px]"
                              onClick={() => void runUse(offer.entry.id)}
                            >
                              Use
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <section className="border border-border bg-surface">
                <header className="flex h-8 items-center justify-between border-b border-border px-3">
                  <span className="section-label">Available engines</span>
                  <span className="text-[10px] text-muted-dim">
                    {available.length}
                  </span>
                </header>
                {loading ? (
                  <div className="flex items-center gap-2 px-3 py-6 text-[11.5px] text-muted-dim">
                    <Loader2 className="size-3.5 animate-spin" />
                    Detecting compatible engines
                  </div>
                ) : available.length === 0 ? (
                  <div className="px-3 py-6 text-[11.5px] text-muted-dim">
                    Every compatible engine is already installed.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {available.map((offer) => {
                      const entry = offer.entry;
                      const isSelected = selectedId === entry.id;
                      const download = downloadBytesFor(entry, snapshot);
                      const hasUnmet = offer.checks.some(
                        (check) => check.status === "unmet",
                      );
                      const blocked =
                        hasUnmet ||
                        offer.checks.some(
                          (check) => check.status === "unknown",
                        );
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          disabled={blocked}
                          aria-pressed={isSelected}
                          onClick={() => selectEngine(entry.id)}
                          className={cn(
                            "flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition-colors",
                            blocked
                              ? "cursor-not-allowed opacity-55"
                              : "hover:bg-surface-hover/60",
                            isSelected && "bg-surface-hover",
                          )}
                        >
                          <div className="flex min-w-0 gap-2.5">
                            <span
                              className={cn(
                                "mt-0.5 flex size-3.5 shrink-0 items-center justify-center border",
                                isSelected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-input",
                              )}
                            >
                              {isSelected ? <Check className="size-2.5" /> : null}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">
                                  {entry.displayName}
                                </span>
                                <span className="font-mono text-[10px] text-muted-dim">
                                  {entry.pin}
                                </span>
                                {entry.recommended ? (
                                  <StatusChip tone="info">Recommended</StatusChip>
                                ) : null}
                              </div>
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-muted">
                                {entry.purpose}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-dim">
                                <span>{methodLabel(entry)}</span>
                                <span>{entry.license}</span>
                                <span>
                                  {download > 0
                                    ? `${formatBytes(download)} download`
                                    : "Online install"}
                                </span>
                              </div>
                            </div>
                          </div>
                          <StatusChip
                            tone={
                              hasUnmet
                                ? "danger"
                                : blocked
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {blocked ? "Unsupported" : "Ready to install"}
                          </StatusChip>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            <EngineDetails
              offer={selected}
              record={
                selected === null
                  ? undefined
                  : installations.find(
                      (item) => item.optionId === selected.entry.id,
                    )
              }
              snapshot={snapshot}
            />
          </div>
        ) : null}

        {step === "review" && selected === null && loading ? (
          <div className="mt-3 flex items-center gap-2 border border-border bg-surface px-4 py-8 text-[12px] text-muted-dim">
            <Loader2 className="size-4 animate-spin text-primary" />
            Loading engine details...
          </div>
        ) : null}

        {step === "review" && selected !== null ? (
          <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_340px]">
            <div className="flex flex-col border border-border bg-surface">
              <header className="flex h-8 items-center justify-between border-b border-border px-3">
                <span className="section-label">
                  Install {selected.entry.displayName}
                </span>
                <span className="font-mono text-[10px] text-muted-dim">
                  {methodLabel(selected.entry)}
                </span>
              </header>
              <dl className="divide-y divide-border text-[11.5px]">
                <ReviewRow
                  label="Engine"
                  value={`${selected.entry.displayName} (${selected.entry.pin})`}
                />
                <ReviewRow label="Publisher" value={selected.entry.publisher} />
                <ReviewRow
                  label="Download size"
                  value={
                    downloadBytesFor(selected.entry, snapshot) > 0
                      ? formatBytes(downloadBytesFor(selected.entry, snapshot))
                      : "Remote download"
                  }
                />
                <ReviewRow
                  label="Disk after install"
                  value={formatBytes(
                    installedBytesFor(selected.entry, snapshot),
                  )}
                />
                <ReviewRow
                  label="Initial databases"
                  value="None (create or import databases after setup)"
                  mono
                />
                {selected.checks.length > 0 ? (
                  <div className="px-3 py-2.5">
                    <div className="section-label mb-1.5">
                      System compatibility
                    </div>
                    <ul className="flex flex-col gap-1">
                      {selected.checks.map((check) => (
                        <li
                          key={check.kind}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-muted">
                            {REQUIREMENT_LABELS[check.kind]}
                          </span>
                          <StatusChip
                            tone={
                              check.status === "met"
                                ? "success"
                                : check.status === "unmet"
                                  ? "danger"
                                  : check.status === "warn"
                                    ? "warning"
                                    : "neutral"
                            }
                          >
                            {check.status}
                          </StatusChip>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {selected.entry.elevation === "required" ? (
                  <div className="flex items-start gap-2 px-3 py-2 text-warning">
                    <ShieldAlert className="mt-px size-3.5 shrink-0" />
                    <span>
                      Windows will ask for administrator approval once to
                      install the Microsoft packages.
                    </span>
                  </div>
                ) : null}
                {requiresLicense ? (
                  <div className="px-3 py-2.5">
                    <div className="text-muted-dim">License agreement</div>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground">
                      {selected.entry.license}
                    </p>
                    <label
                      htmlFor="setup-license-accept"
                      className="mt-2 flex cursor-pointer items-center gap-2 text-[11.5px]"
                    >
                      <Checkbox
                        id="setup-license-accept"
                        checked={licenseAccepted}
                        onCheckedChange={(checked) =>
                          setLicenseAccepted(Boolean(checked))
                        }
                      />
                      <span>I accept the license terms of this engine.</span>
                    </label>
                  </div>
                ) : null}
              </dl>

              <div className="mt-auto flex items-center justify-between border-t border-border px-3 py-2.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1.5 px-2 text-[11px] text-muted-dim hover:text-foreground"
                      onClick={goBackFromReview}
                    >
                      <ArrowLeft className="size-3" />
                      {directEngineMode ? "Back to Engines" : "Back"}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {directEngineMode
                      ? "Return to Engines page"
                      : "Choose another engine"}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 gap-1.5 px-3 text-[11.5px]"
                      disabled={!canInstall}
                      onClick={() => void runInstall()}
                    >
                      Install {selected.entry.displayName}
                      <ArrowRight className="size-3" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {!canContinue
                      ? "Engine cannot be installed on this machine"
                      : requiresLicense && !licenseAccepted
                        ? "Accept license agreement before installing"
                        : `Download and configure ${selected.entry.displayName}`}
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>

            <EngineDetails
              offer={selected}
              record={installations.find(
                (item) => item.optionId === selected.entry.id,
              )}
              snapshot={snapshot}
            />
          </div>
        ) : null}

        {step === "install" ? (
          <div className="mt-3 border border-border bg-surface">
            <header className="flex h-8 items-center justify-between border-b border-border px-3">
              <span className="section-label">Installing {installedName}</span>
              {job !== null ? (
                <span className="font-mono text-[10px] text-muted-dim">
                  {job.state}
                </span>
              ) : null}
            </header>
            <div className="flex flex-col gap-3 px-3 py-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="text-muted">{activity || "Working"}</span>
                  {percent !== null ? (
                    <span className="font-mono text-foreground">{percent}%</span>
                  ) : null}
                </div>
                {job !== null ? (
                  <JobProgressBar job={job} />
                ) : (
                  <div className="h-1.5 w-full overflow-hidden border border-border bg-surface-alt">
                    <div className="h-full w-1/3 animate-pulse bg-primary/70" />
                  </div>
                )}
              </div>

              {job !== null ? <JobStageList job={job} /> : null}

              {job?.state === "waiting-for-user" &&
              job.waitingAction === "confirm-cancel" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border border-warning/40 bg-warning/10 px-3 py-2 text-[11.5px]">
                  <span className="text-foreground">
                    Cancel during an irreversible stage?
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void confirmIrreversibleCancel(false)}
                    >
                      Keep running
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void confirmIrreversibleCancel(true)}
                    >
                      Confirm cancel
                    </Button>
                  </div>
                </div>
              ) : null}

              {jobId !== null ? (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 border-border px-2 text-[11px] text-muted-dim hover:text-destructive"
                    onClick={() => void cancelActiveJob()}
                  >
                    Cancel installation
                  </Button>
                </div>
              ) : (
                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[11px] text-muted-dim hover:text-foreground"
                    onClick={resetToSelect}
                  >
                    Back to engines
                  </Button>
                  {selected !== null ? (
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 px-3 text-[11.5px]"
                      onClick={() => void runInstall()}
                    >
                      Retry installation
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {step === "done" ? (
          <div className="mt-3 border border-border bg-surface">
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-success" />
                <span className="font-semibold">{installedName} is ready</span>
              </div>
              <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted-dim">
                <Loader2 className="size-3 animate-spin" />
                Redirecting to Engines...
              </span>
            </div>
            <div className="flex flex-col gap-3 px-3 py-3">
              <p className="text-[11.5px] leading-relaxed text-muted">
                The engine is ready. Create a database or install a resource
                pack from Data Hub to start querying.
              </p>
              {verification !== null ? (
                <div className="flex items-center gap-2 border border-border bg-surface-alt/50 px-2.5 py-1.5 font-mono text-[10.5px] text-muted">
                  <StatusDot tone={verification.ok ? "success" : "warning"} />
                  {verification.detail ?? "Connection verified"}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button asChild size="sm" className="h-7 px-3 text-[11.5px]">
                  <Link href="/playground">Open editor</Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-7 border-border px-2.5 text-[11px]"
                >
                  <Link href="/engines">Manage engines</Link>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px] text-muted-dim hover:text-foreground"
                  onClick={resetToSelect}
                >
                  Install another engine
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {step === "select" ? (
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
            <span className="text-[11px] text-muted-dim">
              {selected === null
                ? "Select an engine to continue."
                : `${selected.entry.displayName} selected`}
            </span>
            <Button
              type="button"
              size="sm"
              className="h-7 gap-1.5 px-3 text-[11.5px]"
              disabled={!canContinue}
              onClick={() => setStep("review")}
            >
              Continue
              <ArrowRight className="size-3" />
            </Button>
          </div>
        ) : null}
      </div>
    </PageShell>
  );
}
