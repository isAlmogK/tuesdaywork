import { AcceptButton } from "../accept-invite/[id]/accept-button";

export function PendingInvitations({ invitations, next }: { invitations: { id: string; organizationName?: string }[]; next: string | null }) {
  return (
    <section aria-labelledby="pending-invitations" className="mb-6 space-y-3 border-b pb-6">
      <h2 id="pending-invitations" className="text-sm font-medium">Pending invitations</h2>
      <ul className="space-y-2">
        {invitations.map((invitation) => {
          const team = invitation.organizationName ?? "a team";
          return (
            <li key={invitation.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <span className="min-w-0 truncate text-sm">{team}</span>
              <AcceptButton invitationId={invitation.id} team={team} label="Join" ariaLabel={`Join ${team}`} redirectTo={next ?? "/"} className="w-auto" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
