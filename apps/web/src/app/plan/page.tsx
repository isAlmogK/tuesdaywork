import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DeleteAccount } from "@/app/(app)/settings/preferences/delete-account";
import { DeleteTeam } from "@/app/(app)/settings/team/delete-team";
import { ContactSupportButton, SupportDialog } from "@/components/shell/support-dialog";
import { TeamMenu } from "@/components/shell/team-menu";
import { PRICES_TAX_NOTE, PRICING, usd } from "@/components/site/content";
import { buttonVariants } from "@/components/ui/button";
import { onboardingPath } from "@/lib/auth-helpers";
import { auth, call, plans } from "@/lib/core";
import { adminsLine, askAdminLine, mailboxesUsed, membersUsed, planHeading, planLines } from "@/lib/plan-text";
import { currentCaller, currentPlan, currentSession } from "@/lib/session";
import { isLeadRole, isOwnerRole } from "@/lib/team-caller";
import { loadSupportInfo } from "@/lib/support";
import { callerForTeam, listTeams, memberRoleIn } from "@/lib/teams";
import { cn } from "@/lib/utils";
import { InvoiceForm } from "./invoice-form";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { title: "Plan · Tuesday", robots: { index: false } };

/** The plans in the landing page's order, from the landing page's own numbers (components/site/content.ts). */
const PLANS = (["team", "growth", "business"] as const).map((id) => ({ id, ...PRICING[id] }));

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The plan screen: where a locked team lands, and where See plans
 * goes. Tuesday Cloud only. It never calls requireCaller, whose gate sends locked teams here, so the two can't loop.
 * ?team=<id> shows another of the person's teams (the plan emails link to it); an id they aren't a member of is ignored.
 * Switching team, creating one, signing out, deleting and Contact support stay reachable here, since the app is behind
 * the gate.
 */
export default async function PlanPage({ searchParams }: { searchParams: SearchParams }) {
  if (plans !== "cloud") notFound();
  const session = await currentSession();
  if (!session) redirect(`/sign-in?next=${encodeURIComponent("/plan")}`);
  const asked = (await searchParams).team;
  const chosen = typeof asked === "string" && asked ? await callerForTeam(asked) : null;
  const caller = chosen ?? (await currentCaller());
  if (!caller) redirect(onboardingPath("/plan"));
  const teamId = caller.accountId;
  const requestHeaders = await headers();
  const [plan, teams, role, active, support] = await Promise.all([
    call(caller, "plan.get", {}),
    listTeams(),
    memberRoleIn(teamId),
    currentPlan(),
    loadSupportInfo(),
  ]);
  const teamName = teams.find((t) => t.id === teamId)?.name ?? "Your team";
  const isAdmin = isLeadRole(role);
  const admins = isAdmin ? [] : await auth.api.listMembers({ headers: requestHeaders, query: { organizationId: teamId } })
    .then((r) => r.members.filter((m) => isLeadRole(m.role)).map((m) => m.user.name || m.user.email))
    .catch(() => []);
  const adminNames = adminsLine(admins);
  // Back to work when the active team is working (See plans brought them here).
  const canGoBack = active !== null && active.state !== "locked";

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex h-14 items-center gap-2 border-b px-4 sm:px-6">
        <span className="hidden text-sm font-semibold tracking-tight sm:inline">Tuesday</span>
        <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
          <TeamMenu teams={teams} currentId={teamId} currentName={teamName} role={caller.actor.role} settings={false} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {canGoBack ? (
            <Link href="/my-work" className={cn(buttonVariants({ variant: "ghost" }), "pointer-coarse:h-11")}>
              <ArrowLeftIcon />
              <span className="hidden sm:inline">Back to My Work</span>
              <span className="sm:hidden">Back</span>
            </Link>
          ) : null}
          <ContactSupportButton info={support} />
          <SignOutButton />
        </div>
      </header>
      {/* Requests from here carry the team shown, checked for membership on the server again. */}
      <SupportDialog info={support} teamId={teamId} />

      <main className="mx-auto max-w-3xl space-y-10 px-4 py-8 sm:px-6">
        <section className="space-y-2">
          <h1 className="text-xl font-semibold text-balance">{planHeading(plan, teamName)}</h1>
          {planLines(plan).map((line) => <p key={line} className="text-sm text-muted-foreground">{line}</p>)}
          <p className="text-sm text-muted-foreground tabular-nums">{membersUsed(plan)} · {mailboxesUsed(plan)}</p>
        </section>

        <section aria-labelledby="plans" className="space-y-4">
          <h2 id="plans" className="text-lg font-semibold">Plans</h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {PLANS.map((p) => (
              <li key={p.id} className="space-y-2 rounded-lg border p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">{p.name}</h3>
                  {plan.status === "active" && plan.plan === p.id ? <span className="text-xs text-muted-foreground">Your plan</span> : null}
                </div>
                <p className="tabular-nums">
                  <span className="text-xl font-semibold">{usd(p.yearly)}</span>
                  <span className="text-sm text-muted-foreground"> a month</span>
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">Billed yearly, or {usd(p.monthly)} monthly</p>
                <p className="text-sm tabular-nums">{p.members === null ? "Any number of members" : `Up to ${p.members} members`}</p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Each price is for the whole team, not per member. {PRICES_TAX_NOTE}</p>
        </section>

        {isAdmin ? (
          <section aria-labelledby="invoice" className="space-y-4">
            <div className="space-y-1">
              <h2 id="invoice" className="text-lg font-semibold">Request an invoice</h2>
              <p className="text-sm text-muted-foreground">We email you an invoice. The plan starts as soon as it&apos;s paid.</p>
            </div>
            <InvoiceForm teamId={teamId} plans={PLANS.map((p) => ({ id: p.id, name: p.name }))} initialPlan={plan.plan}
              initialBilling={plan.billing} lastRequestedAt={plan.invoiceRequestedAt} />
          </section>
        ) : plan.state !== "full" || plan.status === "trial" ? (
          <section className="space-y-1 text-sm">
            <p>{askAdminLine(plan, teamName)}</p>
            {adminNames ? <p className="text-muted-foreground">{adminNames}</p> : null}
          </section>
        ) : null}

        <section aria-labelledby="leave" className="space-y-3 border-t pt-6 text-sm">
          <h2 id="leave" className="font-medium">Team and account</h2>
          <p className="text-muted-foreground">
            {isOwnerRole(role) ? `Deleting ${teamName} removes it for everyone. ` : ""}Deleting your account takes you off every team.
          </p>
          <div className="flex flex-wrap gap-2">
            {isOwnerRole(role) ? (
              <DeleteTeam teamId={teamId} teamName={teamName} members={plan.members} teams={teams} />
            ) : null}
            <DeleteAccount email={session.user.email} />
          </div>
        </section>
      </main>
    </div>
  );
}
