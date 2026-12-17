"use client";

import { CheckIcon, ChevronDownIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CreateTeamForm } from "@/app/onboarding/create-team-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { INBOX_COUNTS } from "@/inbox/describe";
import { authClient } from "@/lib/auth-client";
import { otherTeams, teamSettingsHref, type TeamOption } from "./team-menu-items";

/** A full load, so nothing from the old team (pages, undo, Inbox count) carries over. */
export const openTeamHome = () => window.location.assign("/my-work");

/** A team's unread Inbox count beside its name, only when there is one. */
function UnreadCount({ n }: { n: number | undefined }) {
  return n ? <span className="ml-auto text-xs tabular-nums text-muted-foreground">{n}</span> : null;
}

/** The sidebar's team name: switch to another team you belong to, create one, or open Settings. The plan screen uses
 *  it without Settings, which a locked team can't open. */
export function TeamMenu({ teams, currentId, currentName, role, settings = true }: {
  teams: TeamOption[]; currentId: string; currentName: string; role: "admin" | "member"; settings?: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const others = otherTeams(teams, currentId);
  // Each team's unread count, sent by the sidebar's Inbox badge whenever it refreshes.
  const [unread, setUnread] = useState<Record<string, number>>({});
  useEffect(() => {
    const onCounts = (e: Event) => setUnread((e as CustomEvent<Record<string, number>>).detail);
    window.addEventListener(INBOX_COUNTS, onCounts);
    return () => window.removeEventListener(INBOX_COUNTS, onCounts);
  }, []);

  async function switchTo(team: TeamOption) {
    setSwitching(team.id);
    const { error } = await authClient.organization.setActive({ organizationId: team.id });
    if (error) {
      setSwitching(null);
      return void toast.error(error.message ?? `We couldn't open ${team.name}. Try again.`);
    }
    openTeamHome();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex h-8 pointer-coarse:h-11 w-full min-w-0 cursor-pointer items-center gap-1 rounded-md px-2 text-left text-sm font-semibold text-foreground transition-colors duration-100 outline-none hover:bg-sidebar-active focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-active"
          aria-label={`Team: ${switching ? "switching" : currentName}`}
        >
          <span className="min-w-0 flex-1 truncate">{currentName}</span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Teams</DropdownMenuLabel>
          {/* The current team: selecting it just closes the menu. */}
          <DropdownMenuItem aria-current="true">
            <span className="min-w-0 flex-1 truncate font-medium">{currentName}</span>
            <UnreadCount n={unread[currentId]} />
            <CheckIcon />
          </DropdownMenuItem>
          {others.map((team) => (
            <DropdownMenuItem key={team.id} disabled={switching !== null} onSelect={() => void switchTo(team)}>
              <span className="min-w-0 flex-1 truncate">{switching === team.id ? `Opening ${team.name}…` : team.name}</span>
              <UnreadCount n={unread[team.id]} />
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            <PlusIcon />
            Create another team
          </DropdownMenuItem>
          {settings ? (
            <DropdownMenuItem asChild>
              <Link href={teamSettingsHref(role)}>
                <SettingsIcon />
                Settings
              </Link>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create another team</DialogTitle>
            <DialogDescription>A team has its own workspaces, boards and people. You can invite people next.</DialogDescription>
          </DialogHeader>
          <CreateTeamForm next="/my-work" onCreated={openTeamHome} />
        </DialogContent>
      </Dialog>
    </>
  );
}
