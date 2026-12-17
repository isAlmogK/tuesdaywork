/**
 * Tuesday Cloud's plans. Prices and limits are decided in the pricing
 * spec; here each plan has an id, a member limit and a mailbox limit.
 * A limit only refuses adding one more: a team over its limit keeps what it has.
 */
export const PLAN_IDS = ["team", "growth", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
/** Members each plan is for. Null: no limit. A team's own `member_limit` overrides it (founding teams keep 25). */
export const PLAN_MEMBERS: Record<PlanId, number | null> = { team: 15, growth: 50, business: null };
/** Connected mailboxes each plan has room for. A team's own `mailbox_limit` overrides it (extra mailboxes are bought). */
export const PLAN_MAILBOXES: Record<PlanId, number | null> = { team: 2, growth: 5, business: 15 };
/** A trial has no member limit and room for this many mailboxes. */
export const TRIAL_MAILBOXES = 5;
/**
 * Invitations a trial can send in 24 hours, across every trial team one person made: a trial needs no card, and they go
 * out from Tuesday's own address. Rules have their own limit (TRIAL_EMAILS_PER_DAY in automation-text.ts).
 */
export const TRIAL_INVITES_PER_DAY = 50;
export const PLAN_NAMES: Record<PlanId, string> = { team: "Team", growth: "Growth", business: "Business" };

export const PLAN_STATUSES = ["trial", "active", "free_forever"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export const BILLING = ["yearly", "monthly"] as const;
export type Billing = (typeof BILLING)[number];

export const TRIAL_DAYS = 14, GRACE_DAYS = 14, READ_ONLY_DAYS = 90, DELETE_DAYS = 90;

export const isPlanId = (value: string): value is PlanId => (PLAN_IDS as readonly string[]).includes(value);

/** off: self-hosting, nothing about plans runs. cloud: Tuesday Cloud, trials and the lock. */
export type PlansMode = "off" | "cloud";

/** TUESDAY_PLANS: unset, empty or off (default), or cloud. Anything else fails at start-up. */
export function plansFromEnv(env: Record<string, string | undefined>): PlansMode {
  const raw = env.TUESDAY_PLANS?.trim() || "off";
  if (raw !== "off" && raw !== "cloud") throw new Error(`TUESDAY_PLANS must be "off" or "cloud", not "${raw}".`);
  return raw;
}

/**
 * A team's member limit: its own override, else its plan's. Null: no limit (a trial, free_forever, Business, or no plan
 * record). Only enforced with plans on.
 */
export function memberLimitFor(status: PlanStatus | null, plan: PlanId | null, override: number | null): number | null {
  if (status === null || status === "free_forever") return null;
  return override ?? (status === "active" && plan ? PLAN_MEMBERS[plan] : null);
}

/** A team's mailbox limit: its own override, else its plan's, or the trial's. Null: no limit (free_forever, no plan record). */
export function mailboxLimitFor(status: PlanStatus | null, plan: PlanId | null, override: number | null): number | null {
  if (status === null || status === "free_forever") return null;
  return override ?? (status === "trial" ? TRIAL_MAILBOXES : plan ? PLAN_MAILBOXES[plan] : null);
}

export type LimitKind = "members" | "mailboxes";
const LIMITS: Record<LimitKind, Record<PlanId, number | null>> = { members: PLAN_MEMBERS, mailboxes: PLAN_MAILBOXES };
const NOUNS: Record<LimitKind, [string, string]> = { members: ["member", "members"], mailboxes: ["mailbox", "mailboxes"] };

/**
 * Why one more doesn't fit, and the smallest bigger plan with more room (with the plan screen's address when the server
 * knows it). Business, or no plan with more room: contact us. plan null: a trial.
 */
export function limitMessage(kind: LimitKind, input: { plan: PlanId | null; limit: number; appUrl?: string }): string {
  const [one, many] = NOUNS[kind];
  const mine = input.plan ? `Your ${PLAN_NAMES[input.plan]} plan` : "Your trial";
  const has = `${mine} has room for ${input.limit} ${input.limit === 1 ? one : many}.`;
  const room = (id: PlanId) => LIMITS[kind][id] ?? Infinity;
  // A plan above the team's own (any plan for a trial) with more room than it has now.
  const next = PLAN_IDS.slice(input.plan ? PLAN_IDS.indexOf(input.plan) + 1 : 0).find((id) => room(id) > input.limit);
  if (!next) return `${has} Contact us to add more.`;
  const offer = LIMITS[kind][next] === null ? `${PLAN_NAMES[next]} has no limit` : `${PLAN_NAMES[next]} has room for ${LIMITS[kind][next]}`;
  return input.appUrl ? `${has} ${offer}: see ${input.appUrl.replace(/\/+$/, "")}/plan.` : `${has} ${offer}.`;
}
