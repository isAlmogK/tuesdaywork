// The order My Work reads a board's dates: settings.myWorkDateRank on Date and Timeline columns (myWorkDateColumns in
// packages/core/src/my-work/assignment.ts). With no ranks, My Work reads the first Date column, then the Timeline.

type Col = { type: string; settings: Record<string, unknown> };

export const isMyWorkDateType = (type: string) => type === "date" || type === "timeline";

export function myWorkRank(column: { settings: Record<string, unknown> }): number | null {
  const r = column.settings.myWorkDateRank;
  return typeof r === "number" ? r : null;
}

/** The rank that puts a column last: one more than the board's highest, at most 100. */
export function nextMyWorkRank(columns: Col[]): number {
  const ranks = columns.filter((c) => isMyWorkDateType(c.type)).map(myWorkRank).filter((r): r is number => r !== null);
  return Math.min(100, Math.max(0, ...ranks) + 1);
}

/** The columns.update calls that give the checked columns ranks 1, 2, … in order and clear the rest. */
export function rankChanges(columns: (Col & { id: string })[], checkedInOrder: string[]): { columnId: string; rank: number | null }[] {
  return columns.filter((c) => isMyWorkDateType(c.type)).flatMap((c) => {
    const at = checkedInOrder.indexOf(c.id);
    const rank = at < 0 ? null : at + 1;
    return rank === myWorkRank(c) ? [] : [{ columnId: c.id, rank }];
  });
}

/** The first item column My Work reads (myWorkDateColumns in packages/core/src/my-work/assignment.ts): the lowest rank,
 *  then position; with none ranked, the first Date column, then the first Timeline. */
export function firstMyWorkDateColumn<C extends Col & { id: string; scope: string; position: number }>(columns: C[]): C | undefined {
  const items = columns.filter((c) => c.scope === "item" && isMyWorkDateType(c.type)).sort((a, b) => a.position - b.position);
  const ranked = items.filter((c) => myWorkRank(c) !== null).sort((a, b) => myWorkRank(a)! - myWorkRank(b)! || a.position - b.position);
  return ranked[0] ?? items.find((c) => c.type === "date") ?? items.find((c) => c.type === "timeline");
}
