import { limitMessage } from "@tuesday/core";
import { headers } from "next/headers";
import Link from "next/link";
import { auth, call, plans } from "@/lib/core";
import { inviteRoom } from "@/lib/plan-text";
import { requireCaller } from "@/lib/session";
import { InviteForm } from "./invite-form";
import { PendingInvites } from "./pending-invites";

export default async function InvitesPage() {
  const caller = await requireCaller();
  if (caller.actor.role !== "admin") {
    return <p className="text-sm text-muted-foreground">Only admins can invite people.</p>;
  }
  const [all, plan] = await Promise.all([
    auth.api.listInvitations({ headers: await headers() }),
    plans === "cloud" ? call(caller, "plan.get", {}) : null,
  ]);
  const invitations = all
    .filter((i) => i.status === "pending")
    .map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: new Date(i.expiresAt).toISOString() }));
  // Tuesday Cloud: each unexpired invitation holds a place, as core counts them.
  const now = Date.now();
  const room = plan && plan.memberLimit !== null
    ? inviteRoom(plan, invitations.filter((i) => Date.parse(i.expiresAt) > now).length)
    : null;
  return (
    <div className="space-y-4">
      {room ? <p className="text-sm text-muted-foreground tabular-nums">{room.used}</p> : null}
      {room?.full && plan?.memberLimit != null ? (
        <p className="text-sm">
          {limitMessage("members", { plan: plan.plan, limit: plan.memberLimit })}{" "}
          <Link href="/plan" className="font-medium text-primary underline-offset-4 hover:underline">See plans</Link>
        </p>
      ) : (
        <InviteForm />
      )}
      <PendingInvites invitations={invitations} />
    </div>
  );
}
