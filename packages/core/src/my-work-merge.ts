// Merges My Work and Inbox results from several teams into one view. This file has no imports on purpose: the web
// app's Client Components import it at runtime through `@tuesday/core/my-work-merge`. Each team's data was already
// read under that team's row-level security; this only combines what the person may see.

export type TeamRef = { id: string; name: string };
export type TeamTag = { teamId: string; teamName: string };
export const FOCUS_CAP = 7;

/** Who may be in Focus, and in which order (spec 2026-12-01-tuesday-my-work-focus-today): 0 due today, 1 running
 *  today (a range that started on or before today and ends after it), 2 not Focus. Focus is today's work: nothing due
 *  later, nothing undated, nothing overdue (an accepted plan is kept as is). There is no pinning
 *  (spec 2026-12-01-tuesday-my-work-add-and-focus). */
export function focusTier(i: { date: string | null; dateStart?: string | null }, today: string): 0 | 1 | 2 {
  if (i.date === today) return 0;
  if (i.dateStart && i.date && i.dateStart <= today && i.date > today) return 1;
  return 2;
}

type Plan = { itemIds: string[] | null; plannedAt: string | null; shutdownAt: string | null };
interface ItemLike { id: string; name: string; score: number; date: string | null; dateStart?: string | null }
export interface WorkLike {
  today: string;
  items: ItemLike[];
  focus: { itemId: string; reason: string }[];
  brief: string | null;
  aiPending: boolean;
  plan: Plan;
  buckets: { key: string; label: string; itemIds: string[] }[];
  upcoming: { day: string; itemIds: string[] }[];
  later: string[];
  onHold: string[];
  boards: { id: string }[];
}
type Part<W> = { team: TeamRef; work: W };

export type MergedMyWork<W extends WorkLike> = Omit<W, "items" | "focus" | "boards" | "brief"> & {
  items: (W["items"][number] & TeamTag)[];
  focus: { itemId: string; reason: string; teamId: string }[];
  boards: (W["boards"][number] & { teamId: string })[];
  brief: null;
  briefs: { teamId: string; teamName: string; brief: string }[];
  teams: TeamRef[];
  parts: Part<W>[];
};

const latest = (xs: (string | null)[]) => xs.filter((x): x is string => x !== null).sort().at(-1) ?? null;

/** Higher score first, then name: the same score function ran in every team, so scores compare. */
function byScore(score: Map<string, ItemLike>) {
  return (a: string, b: string) => {
    const x = score.get(a)!;
    const y = score.get(b)!;
    return y.score - x.score || x.name.localeCompare(y.name);
  };
}

/** Focus order across teams: focusTier (against each item's own team's today), then score, then name. */
function byFocus(byId: Map<string, ItemLike>, todayOf: Map<string, string>) {
  const score = byScore(byId);
  return (a: string, b: string) => focusTier(byId.get(a)!, todayOf.get(a)!) - focusTier(byId.get(b)!, todayOf.get(b)!) || score(a, b);
}

/** Merges lists that are each already in order, keeping each list's order: a stable k-way merge. */
function mergeOrdered(lists: string[][], cmp: (a: string, b: string) => number): string[] {
  const heads = lists.map(() => 0);
  const out: string[] = [];
  for (;;) {
    let best = -1;
    for (let i = 0; i < lists.length; i++) {
      if (heads[i]! >= lists[i]!.length) continue;
      if (best < 0 || cmp(lists[i]![heads[i]!]!, lists[best]![heads[best]!]!) < 0) best = i;
    }
    if (best < 0) return out;
    out.push(lists[best]![heads[best]!++]!);
  }
}

export function mergeMyWork<W extends WorkLike>(parts: Part<W>[]): MergedMyWork<W> {
  const first = parts[0]!.work;
  const items = parts.flatMap((p) => p.work.items.map((i) => ({ ...i, teamId: p.team.id, teamName: p.team.name })));
  const byId = new Map<string, ItemLike>(items.map((i) => [i.id, i]));
  const cmp = byScore(byId);
  const teamOf = new Map(items.map((i) => [i.id, i.teamId]));
  const reasonOf = new Map(parts.flatMap((p) => p.work.focus.map((f) => [f.itemId, f.reason] as const)));
  const single = parts.length === 1;

  // A team with an accepted plan shows its plan as Focus; planned items are never dropped.
  const planned = mergeOrdered(parts.filter((p) => p.work.plan.itemIds).map((p) => p.work.focus.map((f) => f.itemId)), cmp);
  const rest = parts.filter((p) => !p.work.plan.itemIds).flatMap((p) => p.work.focus.map((f) => f.itemId));
  const todayOf = new Map(parts.flatMap((p) => p.work.items.map((i) => [i.id, p.work.today] as const)));
  const restSorted = single ? rest : [...rest].sort(byFocus(byId, todayOf));
  const focusIds = [...planned, ...restSorted.slice(0, Math.max(0, FOCUS_CAP - planned.length))];

  const union = (lists: string[][]) => (single ? lists[0]! : lists.flat().sort(cmp));
  const plannedParts = parts.filter((p) => p.work.plan.plannedAt);

  return {
    ...first,
    items,
    focus: focusIds.map((itemId) => ({ itemId, reason: reasonOf.get(itemId) ?? "", teamId: teamOf.get(itemId)! })),
    brief: null,
    briefs: parts.flatMap((p) => (p.work.brief ? [{ teamId: p.team.id, teamName: p.team.name, brief: p.work.brief }] : [])),
    aiPending: parts.some((p) => p.work.aiPending),
    plan: {
      itemIds: planned.length ? planned : null,
      plannedAt: latest(parts.map((p) => p.work.plan.plannedAt)),
      shutdownAt: plannedParts.length && plannedParts.every((p) => p.work.plan.shutdownAt) ? latest(plannedParts.map((p) => p.work.plan.shutdownAt)) : null,
    },
    buckets: first.buckets.map((b) => ({ ...b, itemIds: union(parts.map((p) => p.work.buckets.find((x) => x.key === b.key)?.itemIds ?? [])) })),
    upcoming: first.upcoming.map((d) => ({ ...d, itemIds: union(parts.map((p) => p.work.upcoming.find((x) => x.day === d.day)?.itemIds ?? [])) })),
    later: union(parts.map((p) => p.work.later)),
    onHold: union(parts.map((p) => p.work.onHold)),
    boards: parts.flatMap((p) => p.work.boards.map((b) => ({ ...b, teamId: p.team.id }))),
    teams: parts.map((p) => p.team),
    parts,
  } as MergedMyWork<W>;
}

export type InboxCursors = Record<string, { after: string | null; more: boolean }>;

/** Newest first by cursor (`<UTC time with microseconds>_<uuid>`, which sorts as text). Takes `limit` entries; each
 *  team continues after the last of its entries shown, or from where it was if none of its entries made the page. */
export function mergeInboxPages<E extends { cursor: string }>(
  parts: { team: TeamRef; entries: E[]; nextCursor: string | null }[], limit: number, previous: InboxCursors,
): { entries: (E & TeamTag)[]; cursors: InboxCursors; more: boolean } {
  const all = parts.flatMap((p) => p.entries.map((e) => ({ ...e, teamId: p.team.id, teamName: p.team.name })));
  all.sort((a, b) => (a.cursor < b.cursor ? 1 : a.cursor > b.cursor ? -1 : 0));
  const entries = all.slice(0, limit);
  const cursors: InboxCursors = {};
  for (const p of parts) {
    const shown = entries.filter((e) => e.teamId === p.team.id);
    const left = p.entries.length - shown.length;
    cursors[p.team.id] = {
      after: shown.at(-1)?.cursor ?? previous[p.team.id]?.after ?? null,
      more: left > 0 || p.nextCursor !== null,
    };
  }
  return { entries, cursors, more: Object.values(cursors).some((c) => c.more) };
}
