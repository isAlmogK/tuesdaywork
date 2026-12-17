import { afterEach, expect, test, vi } from "vitest";
import { HOURLY_INTERVAL_MS, HOURLY_RUN, shouldStartWorker, startLoop, startWorker, WORKER_RUN } from "./worker";

const core = vi.hoisted(() => ({
  runAllJobs: vi.fn(async () => ({})),
  runHourlyWork: vi.fn(async () => ({ notices: 0, deleted: 0, purged: 0 })),
}));
vi.mock("@/lib/core", () => core);

afterEach(() => {
  vi.useRealTimers();
});

test("the worker runs in Node.js unless on Vercel, during a build, or turned off", () => {
  const node = { NEXT_RUNTIME: "nodejs" };
  expect(shouldStartWorker(node)).toBe(true);
  expect(shouldStartWorker({ ...node, TUESDAY_WORKER: "1" })).toBe(true);
  expect(shouldStartWorker({ ...node, VERCEL: "1" })).toBe(false);
  expect(shouldStartWorker({ ...node, TUESDAY_WORKER: "0" })).toBe(false);
  expect(shouldStartWorker({ ...node, NEXT_PHASE: "phase-production-build" })).toBe(false);
  expect(shouldStartWorker({ NEXT_RUNTIME: "edge" })).toBe(false);
});

test("the loop ticks every interval and never starts a tick while one is running", async () => {
  vi.useFakeTimers();
  let calls = 0;
  let running = 0;
  let most = 0;
  let release = () => {};
  const tick = () => {
    calls += 1;
    running += 1;
    most = Math.max(most, running);
    return new Promise<void>((resolve) => {
      release = () => { running -= 1; resolve(); };
    });
  };
  const stop = startLoop(tick, 5_000);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(calls).toBe(1);
  release();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(calls).toBe(2);
  expect(most).toBe(1);
  stop();
  release();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(calls).toBe(2);
});

test("the worker runs due jobs every 5 seconds and the hourly job once an hour, and starts once per process", async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await startWorker();
  await startWorker();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(core.runAllJobs).toHaveBeenCalledTimes(1);
  expect(core.runAllJobs).toHaveBeenCalledWith(WORKER_RUN);
  expect(core.runHourlyWork).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(HOURLY_INTERVAL_MS - 5_000);
  expect(core.runHourlyWork).toHaveBeenCalledTimes(1);
  expect(core.runHourlyWork).toHaveBeenCalledWith(HOURLY_RUN);
  expect(core.runAllJobs).toHaveBeenCalledTimes(HOURLY_INTERVAL_MS / 5_000);
  const globals = globalThis as typeof globalThis & { __tuesdayWorker?: () => void };
  globals.__tuesdayWorker?.();
  delete globals.__tuesdayWorker;
  await vi.advanceTimersByTimeAsync(HOURLY_INTERVAL_MS);
  expect(core.runHourlyWork).toHaveBeenCalledTimes(1);
  log.mockRestore();
});
