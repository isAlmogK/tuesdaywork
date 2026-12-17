import type { MyWork } from "./types";

export const ALL_TEAMS = "all";
export const TEAM_FILTER_CHANGED = "tuesday:team-filter";
const key = (userId: string) => `tuesday:team-filter:${userId}`;

/** "all" or a team id; a saved team the user has left falls back to all. Shared by My Work and Inbox. */
export function loadTeamFilter(storage: Pick<Storage, "getItem"> | null, userId: string, teamIds: string[]): string {
  try {
    const saved = storage?.getItem(key(userId));
    return saved && teamIds.includes(saved) ? saved : ALL_TEAMS;
  } catch {
    return ALL_TEAMS;
  }
}

export function saveTeamFilter(storage: Pick<Storage, "setItem"> | null, userId: string, value: string): void {
  try {
    storage?.setItem(key(userId), value);
  } catch {
    // Private mode or a full quota: the filter just starts at all teams next time.
  }
}

/** Only one team's part of My Work; "all" returns it unchanged. */
export function filterWork(work: MyWork, teamId: string): MyWork {
  if (teamId === ALL_TEAMS) return work;
  const keep = new Set(work.items.filter((i) => i.teamId === teamId).map((i) => i.id));
  const only = (ids: string[]) => ids.filter((id) => keep.has(id));
  // That team's own plan and zone, so Plan my day / Shut down follows the filter; a team that didn't load has no plan.
  const part = work.parts.find((p) => p.team.id === teamId);
  return {
    ...work,
    timeZone: part?.work.timeZone ?? work.timeZone,
    plan: part?.work.plan ?? { itemIds: null, plannedAt: null, shutdownAt: null },
    items: work.items.filter((i) => keep.has(i.id)),
    focus: work.focus.filter((f) => f.teamId === teamId),
    buckets: work.buckets.map((b) => ({ ...b, itemIds: only(b.itemIds) })),
    upcoming: work.upcoming.map((d) => ({ ...d, itemIds: only(d.itemIds) })),
    later: only(work.later),
    onHold: only(work.onHold),
    boards: work.boards.filter((b) => b.teamId === teamId),
    briefs: work.briefs.filter((b) => b.teamId === teamId),
    parts: work.parts.filter((p) => p.team.id === teamId),
  };
}
