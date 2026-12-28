import type { Column } from "@/lib/types";
import type { Section } from "./view/group-by";
import type { GroupBy } from "./view/types";

/** The toolbar's New item: a row with this name, added to the board's first group, its name open for editing. */
export const NEW_ITEM_NAME = "New item";

/** The board's first group by position, or null when the board has none. */
export function firstGroupId(groups: { id: string; position: number }[]): string | null {
  let first: { id: string; position: number } | null = null;
  for (const g of groups) if (!first || g.position < first.position) first = g;
  return first?.id ?? null;
}

/** Where an add row's item goes: a board group, and the label it starts with when the section is a status label. */
export interface NewItemTarget { groupId: string; values?: Record<string, unknown> }

const LABEL_TYPES = new Set(["status", "priority"]);

/**
 * The target of a section's add row (table) or lane (kanban), or null when it can't take new items: board groups take
 * them; Status and Priority sections add to the board's first group with that label set ("No status" leaves it empty).
 */
export function newItemTarget(
  groupBy: GroupBy,
  section: Pick<Section, "group" | "virtual" | "value">,
  board: { groups: { id: string; position: number }[]; columns: Pick<Column, "id" | "type">[] },
): NewItemTarget | null {
  if (groupBy.kind === "groups") return section.virtual ? null : { groupId: section.group.id };
  if (groupBy.kind !== "column") return null;
  const column = board.columns.find((c) => c.id === groupBy.columnId);
  const groupId = firstGroupId(board.groups);
  if (!column || !LABEL_TYPES.has(column.type) || !groupId) return null;
  return typeof section.value === "string" ? { groupId, values: { [column.id]: section.value } } : { groupId };
}

/** Where items.create puts a new row, with its values: a subitem goes to its parent (core puts it in the parent's group). */
export function createPlace({ groupId, parentId, values }: NewItemTarget & { parentId?: string }) {
  return { ...(parentId ? { parentId } : { groupId }), ...(values ? { values } : {}) };
}

export type AddRowAction = { kind: "create"; name: string; keepOpen: boolean } | { kind: "cancel" } | { kind: "none" };

/** The add row's keys: Enter adds and stays open for the next, blur keeps what was typed, Esc cancels. */
export function addRowAction(draft: string, event: "enter" | "blur" | "escape"): AddRowAction {
  if (event === "escape") return { kind: "cancel" };
  const name = draft.trim();
  return name ? { kind: "create", name, keepOpen: event === "enter" } : { kind: "none" };
}
