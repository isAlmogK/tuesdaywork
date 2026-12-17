export const WORKER_INTERVAL_MS = 5_000;
export const WORKER_RUN = { limit: 50, deadlineMs: 4_000 } as const;
/** The hourly job (plan notices and deletions, old file bytes): Vercel Cron calls /api/cron/hourly instead. */
export const HOURLY_INTERVAL_MS = 3_600_000;
export const HOURLY_RUN = { deadlineMs: 50_000 } as const;

/** The self-host worker runs in the Node.js server, except on Vercel (cron runs jobs there), during a build, or with TUESDAY_WORKER=0. */
export function shouldStartWorker(env: Record<string, string | undefined>): boolean {
  if (env.NEXT_RUNTIME !== "nodejs" || env.NEXT_PHASE === "phase-production-build") return false;
  return !env.VERCEL && env.TUESDAY_WORKER !== "0";
}

/** Calls tick every intervalMs and never starts one while the last is running. Returns a stop function. */
export function startLoop(tick: () => Promise<unknown>, intervalMs = WORKER_INTERVAL_MS): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    tick()
      .catch((err: unknown) => console.error("[tuesday] automation worker tick failed", err))
      .finally(() => { busy = false; });
  }, intervalMs);
  (timer as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}

/** Starts the loops once per server process (instrumentation.ts calls it): due jobs every 5 seconds, the hourly job every hour. */
export async function startWorker(): Promise<void> {
  const globals = globalThis as typeof globalThis & { __tuesdayWorker?: () => void };
  if (globals.__tuesdayWorker) return;
  const { runAllJobs, runHourlyWork } = await import("@/lib/core");
  if (globals.__tuesdayWorker) return;
  const stopJobs = startLoop(() => runAllJobs(WORKER_RUN));
  const stopHourly = startLoop(() => runHourlyWork(HOURLY_RUN), HOURLY_INTERVAL_MS);
  globals.__tuesdayWorker = () => {
    stopJobs();
    stopHourly();
  };
  console.log("[tuesday] automation worker started: every 5 seconds, and the hourly job every hour (set TUESDAY_WORKER=0 to turn it off)");
}
