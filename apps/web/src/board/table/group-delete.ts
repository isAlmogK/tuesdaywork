import type { Item } from "@/lib/types";

export interface GroupCounts { items: number; subitems: number }

/** The group's items and subitems on screen (deleted ones aren't loaded). */
export function groupItemCounts(items: Item[], groupId: string): GroupCounts {
  let top = 0;
  let subs = 0;
  for (const item of items) {
    if (item.groupId !== groupId) continue;
    if (item.parentId) subs++;
    else top++;
  }
  return { items: top, subitems: subs };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The delete-group confirm: what goes with the group. */
export function deleteGroupDescription({ items, subitems }: GroupCounts): string {
  const end = "This can't be undone.";
  if (items === 0) return `The group is empty. ${end}`;
  const what = subitems ? `${plural(items, "item")} and their ${plural(subitems, "subitem")} are` : `${plural(items, "item")} ${items === 1 ? "is" : "are"}`;
  return `${what} deleted with it. ${end}`;
}
