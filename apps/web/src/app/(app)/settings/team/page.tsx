import { notFound } from "next/navigation";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { isOwnerRole } from "@/lib/team-caller";
import { listTeams, memberRoleIn } from "@/lib/teams";
import { filesFit } from "@/server/team-export";
import { DeleteTeam } from "./delete-team";
import { ExportTeam } from "./export-team";
import { TeamNameForm } from "./team-name-form";
import { TimeZoneForm } from "./time-zone-form";

export default async function TeamSettingsPage() {
  const caller = await requireCaller();
  if (caller.actor.role !== "admin") notFound();
  const [team, zone, role, { members }, teams, everything] = await Promise.all([
    call(caller, "team.get", {}), call(caller, "settings.getTimeZone", {}), memberRoleIn(caller.accountId), call(caller, "members.list", {}), listTeams(),
    call(caller, "export.manifest", {}),
  ]);
  return (
    <section className="space-y-6">
      <h2 className="text-lg font-semibold">Team</h2>
      <TeamNameForm key={team.name} initial={team.name} />
      <TimeZoneForm key={zone.effective} initial={zone.effective} />
      <div className="space-y-3 border-t pt-6 text-sm">
        <h3 className="font-medium">Export everything</h3>
        <p className="max-w-prose text-muted-foreground">
          One zip with every board as CSV, every doc as Markdown, your uploaded files, and all records as JSON. Passwords, tokens and
          anything deleted stay out.
        </p>
        <ExportTeam files={everything.files.length} bytes={everything.filesBytes} fits={filesFit(everything)} />
      </div>
      {/* Owners only: admins can't delete the team. */}
      {isOwnerRole(role) ? (
        <div className="space-y-2 border-t pt-6 text-sm">
          <h3 className="font-medium">Delete this team</h3>
          <p className="text-muted-foreground">Its workspaces, boards, docs and files are deleted for everyone.</p>
          <DeleteTeam teamId={caller.accountId} teamName={team.name} members={members.length} teams={teams} />
        </div>
      ) : null}
    </section>
  );
}
