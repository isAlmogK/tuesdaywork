import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { TermsConsent } from "@/components/terms-consent";
import { joinableInvitations, safeNext, withoutAuthError } from "@/lib/auth-helpers";
import { auth, plans } from "@/lib/core";
import { isPersonalEmail } from "@/lib/personal-email";
import { currentCaller, currentSession } from "@/lib/session";
import { ActivateTeam } from "./activate-team";
import { CreateTeamForm } from "./create-team-form";
import { PendingInvitations } from "./pending-invitations";
import { WorkEmailNudge } from "./work-email-nudge";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const next = withoutAuthError(safeNext((await searchParams).next));
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  if (await currentCaller()) redirect(next ?? "/");
  const requestHeaders = await headers();
  // A new session has no active team. If the user already belongs to one, re-activate it and go back to next.
  const teams = await auth.api.listOrganizations({ headers: requestHeaders });
  const first = teams[0];
  if (first) {
    return (
      <AuthCard title="Welcome back">
        <ActivateTeam organizationId={first.id} name={first.name} next={next} />
      </AuthCard>
    );
  }
  const invitations = joinableInvitations(await auth.api.listUserInvitations({ headers: requestHeaders }).catch(() => []));
  return (
    <AuthCard
      title="Name your team"
      description="Your team shares workspaces and boards. You can invite people next."
      lead={invitations.length ? <PendingInvitations invitations={invitations} next={next} />
        // Tuesday Cloud, with no invitation waiting: a personal address is nudged to a work one.
        : plans === "cloud" && isPersonalEmail(session.user.email) ? <WorkEmailNudge email={session.user.email} /> : undefined}
    >
      <CreateTeamForm next={next} />
      {plans === "cloud" ? <TermsConsent /> : null}
    </AuthCard>
  );
}
