"use client";

import { useState } from "react";
import { toast } from "sonner";
import { openTeamHome } from "@/components/shell/team-menu";
import { leaveTarget, type TeamOption } from "@/components/shell/team-menu-items";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Better Auth's refusal for the last owner, in Tuesday's words (the page hides the button for them already). */
const ONLY_OWNER = "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER";

export function LeaveTeam({ teamId, teamName, teams }: { teamId: string; teamName: string; teams: TeamOption[] }) {
  const [busy, setBusy] = useState(false);

  async function leave() {
    setBusy(true);
    const { error } = await authClient.organization.leave({ organizationId: teamId });
    if (error) {
      setBusy(false);
      return void toast.error(error.code === ONLY_OWNER ? "You're this team's only owner, so you can't leave it." : (error.message ?? "We couldn't take you off the team. Try again."));
    }
    const next = leaveTarget(teams, teamId);
    if (next.kind === "onboarding") return window.location.assign("/onboarding");
    const switched = await authClient.organization.setActive({ organizationId: next.id });
    // Without an active team, onboarding opens the first team left.
    if (switched.error) return window.location.assign("/onboarding");
    openTeamHome();
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={busy}>{busy ? "Leaving…" : "Leave team"}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave {teamName}?</AlertDialogTitle>
          <AlertDialogDescription>You lose access to its boards and docs. An admin can invite you again.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void leave()}>Leave team</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
