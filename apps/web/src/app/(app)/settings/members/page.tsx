import { headers } from "next/headers";
import { isOnlyOwner } from "@/components/shell/team-menu-items";
import { auth, call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { LeaveTeam } from "./leave-team";

export default async function MembersPage() {
  const caller = await requireCaller();
  const requestHeaders = await headers();
  const [{ members }, owners, teams] = await Promise.all([
    call(caller, "members.list", {}),
    auth.api.listMembers({ headers: requestHeaders, query: { organizationId: caller.accountId, filterField: "role", filterValue: "owner" } }),
    auth.api.listOrganizations({ headers: requestHeaders }),
  ]);
  const team = teams.find((t) => t.id === caller.accountId);
  const onlyOwner = isOnlyOwner(owners.members.map((m) => m.userId), caller.actor.userId);
  return (
    <div className="space-y-8">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className="py-2 font-medium">Name</th><th className="py-2 font-medium">Email</th><th className="py-2 font-medium">Role</th></tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId} className="border-t">
              <td className="py-2">{m.name || "—"}</td>
              <td className="py-2 text-muted-foreground">{m.email}</td>
              <td className="py-2 capitalize">{m.role}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="space-y-2 border-t pt-6 text-sm">
        <h2 className="font-medium">Leave this team</h2>
        {onlyOwner ? (
          <p className="text-muted-foreground">You&apos;re this team&apos;s only owner, so you can&apos;t leave it.</p>
        ) : (
          <>
            <p className="text-muted-foreground">You stop seeing its workspaces, boards and docs. Your other teams stay as they are.</p>
            <LeaveTeam teamId={caller.accountId} teamName={team?.name ?? "this team"} teams={teams.map((t) => ({ id: t.id, name: t.name }))} />
          </>
        )}
      </section>
    </div>
  );
}
