import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { PATH_HEADER, onboardingPath, safeNext, withoutAuthError } from "./auth-helpers";
import { auth, call, getCaller, plans, type Caller } from "./core";
import type { PlanInfo } from "./plan-text";

export const currentSession = cache(async () => auth.api.getSession({ headers: await headers() }));

export const currentCaller = cache(async (): Promise<Caller | null> => getCaller(await headers()));

/** The active team's plan (plan.get, which a locked team may still run), read once per request. Null with plans off
 *  (self-hosting) or without an active team. */
export const currentPlan = cache(async (): Promise<PlanInfo | null> => {
  if (plans !== "cloud") return null;
  const caller = await currentCaller();
  return caller ? call(caller, "plan.get", {}) : null;
});

/** For pages: the caller, or a redirect to sign-in (no session) or onboarding (no active team, which every new
 *  sign-in starts with). Onboarding re-activates a team and returns to the page asked for. On Tuesday Cloud a locked
 *  team goes to /plan, which never calls this, so the two can't send each other round in circles. The check is here
 *  and not in the app layout because moving between pages re-renders the page, not the layout. */
export async function requireCaller(): Promise<Caller> {
  const caller = await currentCaller();
  if (caller) {
    if ((await currentPlan())?.state === "locked") redirect("/plan");
    return caller;
  }
  if (!(await currentSession())) redirect("/sign-in");
  const next = withoutAuthError(safeNext((await headers()).get(PATH_HEADER) ?? undefined));
  redirect(onboardingPath(next));
}
