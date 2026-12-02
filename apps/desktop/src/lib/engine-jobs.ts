import type { Job } from "@/shared/engines";

const FINISHED_STATES = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
]);

const JOB_STATE_LABELS: Record<Job["state"], string> = {
  queued: "Queued",
  running: "Running",
  "waiting-for-user": "Waiting for you",
  succeeded: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};

const POLL_INTERVAL_MS = 250;
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

export function isJobFinished(job: Job | null | undefined): boolean {
  return job !== null && job !== undefined && FINISHED_STATES.has(job.state);
}

export function jobStateLabel(job: Job): string {
  return JOB_STATE_LABELS[job.state] ?? "Working";
}

export async function waitForJob(
  jobId: string,
  onUpdate?: (job: Job) => void,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Job | null> {
  const bridge = window.logixzen?.setup;
  if (!bridge) return null;
  const deadline = Date.now() + timeoutMs;
  let latest: Job | null = null;

  while (Date.now() < deadline) {
    const result = await bridge.getJob(jobId);
    if (!result.ok) break;
    if (result.data) {
      latest = result.data;
      onUpdate?.(result.data);
      if (FINISHED_STATES.has(result.data.state)) return result.data;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, POLL_INTERVAL_MS);
    });
  }

  return latest;
}
