export interface TeamOption { id: string; name: string }

/** The team menu lists the current team first, then these: every other team, by name. */
export function otherTeams(teams: TeamOption[], currentId: string): TeamOption[] {
  return teams.filter((t) => t.id !== currentId).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** The menu's Settings link: the Team tab is admin-only, so members land on Members. */
export function teamSettingsHref(role: "admin" | "member"): string {
  return role === "admin" ? "/settings/team" : "/settings/members";
}

/** Where to go after leaving a team: the next team (as the menu lists them), or onboarding when none is left. */
export function leaveTarget(teams: TeamOption[], leftId: string): { kind: "team"; id: string } | { kind: "onboarding" } {
  const [next] = otherTeams(teams, leftId);
  return next ? { kind: "team", id: next.id } : { kind: "onboarding" };
}

/** Better Auth refuses to let a team's only owner leave; the Members page says so instead of offering the button. */
export function isOnlyOwner(ownerIds: string[], userId: string): boolean {
  return ownerIds.length === 1 && ownerIds[0] === userId;
}
