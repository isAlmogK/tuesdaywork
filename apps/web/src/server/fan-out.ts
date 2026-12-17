import type { TeamRef } from "@tuesday/core/my-work-merge";
import type { Result } from "@/lib/result";
import { toFailure } from "@/lib/to-failure";

export const TEAM_TIMEOUT_MS = 5000;

/** Runs `run` for every team in parallel. A team that throws or takes longer than the timeout is a failed Result,
 *  so one slow team never blanks the others. */
export async function fanOut<T, X extends { team: TeamRef }>(teams: X[], run: (t: X) => Promise<T>, timeoutMs = TEAM_TIMEOUT_MS) {
  return Promise.all(teams.map(async (t) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Result<T>>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, code: "timeout", message: `Couldn't load ${t.team.name}.` }), timeoutMs);
    });
    const result = await Promise.race([
      run(t).then((data): Result<T> => ({ ok: true, data }), (err): Result<T> => toFailure(err)),
      timeout,
    ]);
    clearTimeout(timer);
    return { team: t.team, result };
  }));
}

/**
 * The teams that didn't answer, in two lists: `locked` answered plan_required (Tuesday Cloud: its trial or plan has
 * ended), which My Work and the Inbox leave out with one quiet line; `failed` is anything else, offered a Retry.
 * This file imports nothing server-only, so Client Components use it too.
 */
export function splitFailures(results: { team: TeamRef; result: Result<unknown> }[]): { failed: TeamRef[]; locked: TeamRef[] } {
  const failed: TeamRef[] = [], locked: TeamRef[] = [];
  for (const { team, result } of results) if (!result.ok) (result.code === "plan_required" ? locked : failed).push(team);
  return { failed, locked };
}
