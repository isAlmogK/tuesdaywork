import type { ActionOutput } from "@tuesday/core";

// The words of the trial countdown, the plan screen and Settings → Plan (spec 2026-12-16-tuesday-trial-and-lock-design.md,
// P6). Pure and type-only imports, so Client Components can use it. Every date comes from plan.get (teamAccess in core);
// dates read in UTC, like the plan emails.

export type PlanInfo = ActionOutput<"plan.get">;

const DAY_MS = 86_400_000;
const COUNTDOWN_MS = 7 * DAY_MS;
const PLAN_NAMES: Record<NonNullable<PlanInfo["plan"]>, string> = { team: "Team", growth: "Growth", business: "Business" };

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "1 January". */
const short = (iso: string) => dayMonth.format(new Date(iso));
/** "13 June 2027". */
export const longDate = (iso: string) => fullDate.format(new Date(iso));
/** Whole calendar days (UTC) from `now` to `then`. */
const calendarDays = (then: Date, now: Date) =>
  Math.round((Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate()) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY_MS);

/** A paid team (its plan ended), as opposed to a trial or a team with no record. */
const wasPaid = (p: PlanInfo) => p.status === "active";

/**
 * The slim line at the top of the app, or null. A trial's last 7 days (everyone), grace (admins: only they can renew)
 * and read-only (everyone: it says why changes fail). `link`: show "See plans" (admins only).
 */
export function bannerText(p: PlanInfo, now: Date, isAdmin: boolean): { text: string; link: boolean } | null {
  if (p.state === "full" && p.status === "trial" && p.endsAt) {
    const end = new Date(p.endsAt);
    const left = end.getTime() - now.getTime();
    if (left <= 0 || left > COUNTDOWN_MS) return null;
    const days = calendarDays(end, now);
    const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    return { text: `Your trial ends ${when}.`, link: isAdmin };
  }
  if (p.state === "grace" && p.paidUntil && p.endsAt) {
    if (!isAdmin) return null;
    return { text: `Your plan ended on ${short(p.paidUntil)}. Renew by ${short(p.endsAt)} to keep working.`, link: true };
  }
  if (p.state === "read_only") return { text: "Your plan has ended. You can read everything, but not change it.", link: isAdmin };
  return null;
}

/** The plan screen's title. */
export function planHeading(p: PlanInfo, team: string): string {
  if (p.state === "locked") return wasPaid(p) ? `The plan for ${team} has ended` : `The trial for ${team} has ended`;
  if (p.state === "grace" || p.state === "read_only") return `The plan for ${team} has ended`;
  if (p.status === "free_forever") return `${team} is on Tuesday for free`;
  if (p.status === "active" && p.plan) return `${team} is on the ${PLAN_NAMES[p.plan]} plan`;
  return `${team} is on a free trial`;
}

/** The lines under the title: what works now and the dates. "Safe until" only when the team has a deletion date. */
export function planLines(p: PlanInfo): string[] {
  const safe = p.deleteAt ? [`Your data is safe until ${longDate(p.deleteAt)}.`] : [];
  if (p.state === "locked") return [`It's locked until an admin ${wasPaid(p) ? "renews the plan" : "chooses a plan"}.`, ...safe];
  if (p.state === "read_only") return [`You can read everything, but not change it.${p.lockedAt ? ` It locks on ${longDate(p.lockedAt)}.` : ""}`, ...safe];
  if (p.state === "grace" && p.paidUntil && p.endsAt) return [`It ended on ${longDate(p.paidUntil)}. Renew by ${longDate(p.endsAt)} to keep working.`];
  if (p.status === "trial" && p.endsAt) return [`The trial ends on ${longDate(p.endsAt)}.`];
  if (p.status === "active" && p.paidUntil) {
    // paid_until is the first moment not paid for: the last day paid is the one before.
    const last = new Date(Date.parse(p.paidUntil) - 1).toISOString();
    return [`Paid until ${longDate(last)}${p.billing ? `, billed ${p.billing}` : ""}.`];
  }
  return [];
}

/** "4 of 15 members", or "4 members" when there is no limit. */
export function membersUsed(p: Pick<PlanInfo, "members" | "memberLimit">): string {
  const noun = (n: number) => (n === 1 ? "member" : "members");
  return p.memberLimit === null ? `${p.members} ${noun(p.members)}` : `${p.members} of ${p.memberLimit} ${noun(p.memberLimit)}`;
}

/** "1 of 2 mailboxes", or "1 mailbox" when there is no limit. */
export function mailboxesUsed(p: Pick<PlanInfo, "mailboxes" | "mailboxLimit">): string {
  const noun = (n: number) => (n === 1 ? "mailbox" : "mailboxes");
  return p.mailboxLimit === null ? `${p.mailboxes} ${noun(p.mailboxes)}` : `${p.mailboxes} of ${p.mailboxLimit} ${noun(p.mailboxLimit)}`;
}

/** Core's PLAN_LIMIT error code (Better Auth): the team's plan has no room for one more member. */
export const PLAN_LIMIT = "PLAN_LIMIT";

/**
 * Settings → Invites: members used (and invitations waiting, which hold a place each), and whether the form gives way to
 * the limit's sentence. Full matches core: members plus waiting invitations reach the limit.
 */
export function inviteRoom(p: Pick<PlanInfo, "members" | "memberLimit">, pending: number): { used: string; full: boolean } {
  const used = `${membersUsed(p)}${pending > 0 ? `, ${pending} invited` : ""}`;
  return { used, full: p.memberLimit !== null && p.members + pending >= p.memberLimit };
}

/** Settings → Email: mailboxes used, and whether Connect mailbox gives way to the limit's sentence. */
export function mailboxRoom(p: Pick<PlanInfo, "mailboxes" | "mailboxLimit">): { used: string; full: boolean } {
  return { used: mailboxesUsed(p), full: p.mailboxLimit !== null && p.mailboxes >= p.mailboxLimit };
}

/** The toast when accepting an invitation is refused: a full team is named; anything else keeps the server's words. */
export function acceptError(error: { code?: string; message?: string }, team: string): string {
  if (error.code === PLAN_LIMIT) return `${team} is full on its plan. Ask an admin to make room.`;
  return error.message ?? "We couldn't accept the invitation.";
}

/** For members, who can't ask for an invoice. */
export function askAdminLine(p: PlanInfo, team: string): string {
  const paidOnce = wasPaid(p) || p.state === "grace" || p.state === "read_only";
  return `Ask an admin of ${team} to ${paidOnce ? "renew the plan" : "choose a plan"}.`;
}

/** "Dana", "Dana and Sam", "Dana, Sam and Noa". */
const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** "Admins: Dana, Sam and Noa." Null when there are none to name. */
export function adminsLine(names: string[]): string | null {
  if (names.length === 0) return null;
  return `${names.length === 1 ? "Admin" : "Admins"}: ${listed(names)}.`;
}

/** Delete team's dialog: what goes, how many people lose it, and that it's for good. */
export function deleteTeamText(members: number): string {
  const others = members > 1 ? `, and its ${members} members lose access` : "";
  return `Its workspaces, boards, docs and files are deleted for good${others}. This can't be undone.`;
}

/** My Work and the Inbox leave out teams whose plan has ended, with this one line for all of them. Null when none. */
export function lockedTeamsLine(teams: string[]): string | null {
  if (teams.length === 0) return null;
  return teams.length === 1 ? `${teams[0]} needs a plan, so its work isn't shown here.` : `${listed(teams)} need a plan, so their work isn't shown here.`;
}

/** Delete my account's check: the typed address is the person's own, ignoring case and spaces at the ends. */
export function emailMatches(typed: unknown, email: string): boolean {
  return typeof typed === "string" && typed.trim().length > 0 && typed.trim().toLowerCase() === email.trim().toLowerCase();
}

/** Settings → Plan's first line. */
export function planName(p: PlanInfo): string {
  if (p.status === "free_forever") return "Free";
  if (p.status === "active" && p.plan) return `${PLAN_NAMES[p.plan]} plan${p.state === "read_only" || p.state === "locked" ? ", ended" : ""}`;
  if (p.status === "trial") return "Free trial";
  return "No plan";
}

/** Under Request an invoice: paying teams may be shown as customers, and how to say no (/terms#logos). */
export const LOGO_NOTE = {
  before: "Paying customers may be ",
  link: "shown on our site by name and logo",
  after: ". Write to us any time to opt out.",
  href: "/terms#logos",
} as const;
