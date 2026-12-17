"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { nameMatches } from "@/components/delete-workspace";
import { openTeamHome } from "@/components/shell/team-menu";
import { leaveTarget, type TeamOption } from "@/components/shell/team-menu-items";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { deleteTeamText } from "@/lib/plan-text";
import { deleteTeam } from "@/server/plan";

/**
 * Delete team, for owners (Settings → Team and the plan screen). Like deleting a workspace, it waits for the name to be
 * typed; the server checks the role and the name again. Afterwards the next team opens, or onboarding when none is left.
 */
export function DeleteTeam({ teamId, teamName, members, teams }: { teamId: string; teamName: string; members: number; teams: TeamOption[] }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm(typed: string) {
    setBusy(true);
    const res = await deleteTeam(teamId, typed);
    if (!res.ok) {
      setBusy(false);
      return void toast.error(res.message);
    }
    const next = leaveTarget(teams, teamId);
    if (next.kind === "onboarding") return window.location.assign("/onboarding");
    const switched = await authClient.organization.setActive({ organizationId: next.id });
    // Without an active team, onboarding opens the first team left.
    if (switched.error) return window.location.assign("/onboarding");
    openTeamHome();
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
      <AlertDialogTrigger asChild>
        <Button variant="outline">Delete team</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        {/* The content unmounts when the dialog closes, so the typed name starts empty each time. */}
        <ConfirmTeamName name={teamName} members={members} busy={busy} onConfirm={(typed) => void confirm(typed)} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmTeamName({ name, members, busy, onConfirm }: { name: string; members: number; busy: boolean; onConfirm(typed: string): void }) {
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const ok = nameMatches(typed, name) && !busy;
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
        <AlertDialogDescription>{deleteTeamText(members)}</AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-2">
        <Label htmlFor={inputId} className="block font-normal leading-normal">
          Type <span className="font-medium">{name}</span> to confirm
        </Label>
        <Input
          id={inputId}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && ok) {
              e.preventDefault();
              onConfirm(typed);
            }
          }}
        />
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        {/* Stays open while it runs: the page changes when it's done. */}
        <AlertDialogAction variant="destructive" disabled={!ok} onClick={(e) => { e.preventDefault(); onConfirm(typed); }}>
          {busy ? "Deleting…" : "Delete team"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
