import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { auth } from "@/lib/core";
import { currentSession } from "@/lib/session";
import { AcceptButton } from "./accept-button";

export default async function AcceptInvitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await currentSession();
  if (!session) redirect(`/sign-in?next=${encodeURIComponent(`/accept-invite/${id}`)}`);
  const invitation = await auth.api.getInvitation({ query: { id }, headers: await headers() }).catch(() => null);

  if (!invitation) {
    return (
      <AuthCard title="Invitation not available">
        <p className="text-sm text-muted-foreground">
          This invitation is invalid, has expired, or was sent to a different email address than {session.user.email}.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={`Join ${invitation.organizationName}`}>
      <p className="mb-4 text-sm text-muted-foreground">{invitation.inviterEmail} invited you to join {invitation.organizationName} on Tuesday.</p>
      <AcceptButton invitationId={id} team={invitation.organizationName} />
    </AuthCard>
  );
}
