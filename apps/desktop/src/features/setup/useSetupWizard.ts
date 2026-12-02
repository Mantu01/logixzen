"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LICENSE_IDS, type Step } from "@/components/setup/setup-parts";
import { waitForJob } from "@/lib/engine-jobs";
import {
  type EngineOffer,
  type EngineOptionId,
  type InstallationRecord,
  type Job,
  type PlatformSnapshot,
  type VerificationResult,
} from "@/shared/engines";
import { useSqlStore } from "@/sql/useSqlStore";
import { errorMessage } from "@logixzen/ui/lib/utils";

interface SetupFetchResult {
  snapshot: PlatformSnapshot | null;
  offers: EngineOffer[] | null;
  installations: InstallationRecord[] | null;
}

export function useSetupWizard(engineParam: string | null) {
  const router = useRouter();
  const directEngineMode = Boolean(engineParam);
  const [step, setStep] = useState<Step>(engineParam ? "review" : "select");
  const [snapshot, setSnapshot] = useState<PlatformSnapshot | null>(null);
  const [offers, setOffers] = useState<EngineOffer[]>([]);
  const [installations, setInstallations] = useState<InstallationRecord[]>([]);
  const [selectedId, setSelectedId] = useState<EngineOptionId | null>(
    (engineParam as EngineOptionId) || null,
  );
  const [licenseAccepted, setLicenseAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [activity, setActivity] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  const [verification, setVerification] = useState<VerificationResult | null>(
    null,
  );
  const [installedName, setInstalledName] = useState("");
  const activeJobIdRef = useRef<string | null>(null);
  const stageIdsRef = useRef<string[]>([]);

  useEffect(() => {
    activeJobIdRef.current = jobId;
  }, [jobId]);

  useEffect(() => {
    stageIdsRef.current = job ? job.stages.map((stage) => stage.id) : [];
  }, [job]);

  const applySetupState = useCallback((next: SetupFetchResult): void => {
    if (next.snapshot !== null) setSnapshot(next.snapshot);
    if (next.offers !== null) setOffers(next.offers);
    if (next.installations !== null) setInstallations(next.installations);
  }, []);

  const fetchSetupState = useCallback(async (): Promise<SetupFetchResult> => {
    const bridge = window.logixzen?.setup;
    if (bridge === undefined) {
      return { snapshot: null, offers: null, installations: null };
    }
    const [snapshotResult, offerResult, installationResult] = await Promise.all([
      bridge.snapshot(),
      bridge.compatibility(),
      bridge.installations(),
    ]);
    return {
      snapshot: snapshotResult.ok ? snapshotResult.data : null,
      offers: offerResult.ok ? offerResult.data : null,
      installations: installationResult.ok ? installationResult.data : null,
    };
  }, []);

  const load = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      applySetupState(await fetchSetupState());
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [applySetupState, fetchSetupState]);

  useEffect(() => {
    let cancelled = false;
    void fetchSetupState()
      .then((next) => {
        if (cancelled) return;
        applySetupState(next);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applySetupState, fetchSetupState]);

  useEffect(() => {
    const bridge = window.logixzen?.setup;
    if (bridge === undefined) return;
    return bridge.subscribeProgress((event) => {
      if (
        activeJobIdRef.current !== null &&
        event.jobId !== activeJobIdRef.current
      ) {
        return;
      }
      setActivity(event.activity);
      const stageId = stageIdsRef.current[event.stageIndex];
      if (stageId !== undefined && stageId !== "download") {
        setPercent(null);
        return;
      }
      setPercent(event.measure.determinate ? event.measure.percent : null);
    });
  }, []);

  const installedIds = useMemo(
    () => new Set(installations.map((item) => item.optionId)),
    [installations],
  );

  const available = useMemo(
    () =>
      offers
        .filter((offer) => offer.visible && !installedIds.has(offer.entry.id))
        .sort((left, right) =>
          left.entry.displayName.localeCompare(right.entry.displayName),
        ),
    [offers, installedIds],
  );

  const installed = useMemo(
    () =>
      offers.filter(
        (offer) => offer.visible && installedIds.has(offer.entry.id),
      ),
    [offers, installedIds],
  );

  const selected = useMemo(
    () => offers.find((offer) => offer.entry.id === selectedId) ?? null,
    [offers, selectedId],
  );

  const requiresLicense =
    selected !== null && LICENSE_IDS.has(selected.entry.id);

  const unmetChecks = useMemo(
    () =>
      selected === null
        ? []
        : selected.checks.filter(
            (check) => check.status === "unmet" || check.status === "unknown",
          ),
    [selected],
  );

  const canContinue =
    selected !== null && selected.visible && unmetChecks.length === 0;
  const canInstall = canContinue && (!requiresLicense || licenseAccepted);

  const selectEngine = (optionId: EngineOptionId): void => {
    setSelectedId(optionId);
    setLicenseAccepted(false);
  };

  const runUse = async (optionId: EngineOptionId): Promise<void> => {
    const bridge = window.logixzen?.setup;
    if (bridge === undefined) return;
    setError(null);
    try {
      const started = await bridge.switch(optionId);
      if (!started.ok) {
        setError(started.failure.cause);
        return;
      }
      const finished = await waitForJob(started.data.id);
      if (finished !== null && finished.state === "failed") {
        setError(finished.failure?.cause ?? "The engine could not start.");
      }
      await load();
    } catch (useError) {
      setError(errorMessage(useError));
    }
  };

  const runInstall = async (): Promise<void> => {
    if (selected === null) return;
    const bridge = window.logixzen?.setup;
    if (bridge === undefined) return;

    setStep("install");
    setError(null);
    setJob(null);
    setPercent(null);
    setVerification(null);
    setActivity("Preparing installation");
    setInstalledName(selected.entry.displayName);

    try {
      const started = await bridge.startJob({
        optionId: selected.entry.id,
        kind: "install",
      });
      if (!started.ok) {
        setError(started.failure.cause);
        return;
      }
      setJob(started.data);
      setJobId(started.data.id);
      activeJobIdRef.current = started.data.id;
      stageIdsRef.current = started.data.stages.map((stage) => stage.id);

      const finished = await waitForJob(started.data.id, (next) => setJob(next));
      if (finished !== null) setJob(finished);

      if (finished === null) {
        setError("Installation did not report a result. Check the job state.");
        return;
      }
      if (finished.state === "cancelled") {
        setError("Installation cancelled.");
        return;
      }
      if (finished.state !== "succeeded") {
        setError(
          finished.failure?.cause ??
            finished.failure?.detail ??
            "Installation failed.",
        );
        return;
      }

      const check = await bridge.verifyConnection(selected.entry.id);
      if (check.ok) {
        setVerification(check.data);
        if (!check.data.ok) {
          setError(check.data.detail ?? "Connection verification failed.");
          return;
        }
      }

      await load();
      void useSqlStore.getState().autoConnect();
      setStep("done");
    } catch (installError) {
      setError(errorMessage(installError));
    } finally {
      activeJobIdRef.current = null;
      setJobId(null);
    }
  };

  const cancelActiveJob = async (): Promise<void> => {
    const bridge = window.logixzen?.setup;
    if (!bridge || !jobId) return;
    const result = await bridge.cancelJob(jobId);
    if (!result.ok) {
      setError(result.failure.cause);
      return;
    }
    setJob(result.data);
  };

  const confirmIrreversibleCancel = async (proceed: boolean): Promise<void> => {
    const bridge = window.logixzen?.setup;
    if (!bridge || !job) return;
    const result = await bridge.confirmIrreversible(job.id, proceed);
    if (!result.ok) {
      setError(result.failure.cause);
      return;
    }
    setJob(result.data);
  };

  useEffect(() => {
    if (step !== "done") return;
    const timer = window.setTimeout(() => {
      router.push("/engines");
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [step, router]);

  const resetToSelect = (): void => {
    if (directEngineMode) {
      router.push("/engines");
      return;
    }
    setStep("select");
    setSelectedId(null);
    setLicenseAccepted(false);
    setJob(null);
    setPercent(null);
    setActivity("");
    setError(null);
    setVerification(null);
    void load();
  };

  const goBackFromReview = (): void => {
    if (directEngineMode) {
      router.push("/engines");
    } else {
      setStep("select");
    }
  };

  return {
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
  };
}
