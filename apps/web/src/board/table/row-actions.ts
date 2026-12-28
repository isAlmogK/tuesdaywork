import { ArrowDownIcon, ArrowRightLeftIcon, ArrowUpIcon, CopyIcon, Link2Icon, PanelRightOpenIcon, PencilIcon, SquareArrowRightIcon, Trash2Icon, type LucideIcon } from "lucide-react";
import type { Item } from "@/lib/types";
import { itemsLabel } from "./selection";

/**
 * What the row's menu does. With bulkCount (2 or more rows selected, this one among them) duplicate, move, move to
 * board and delete act on the whole selection; otherwise on this row.
 */
export interface RowActionContext {
  /** The sections the view shows (moveOptions): the board's groups, or a status-like column's labels. */
  moves: { id: string; name: string; color: string; current: boolean; run(): void }[];
  /** "Move to group", or "Move to status" and the like. */
  moveLabel: string;
  bulkCount: number;
  open(): void;
  rename(): void;
  duplicate(): void;
  copyLink(): void;
  /** Opens the Move to another board dialog. */
  moveToBoard(): void;
  delete(): void;
  /** Move up and Move down (a top-level row, when the table can reorder rows): whether each can go, and the move. */
  steps?: { up: boolean; down: boolean; run(step: -1 | 1): void };
}

export type RowAction =
  | { kind: "action"; key: string; label: string; icon: LucideIcon; destructive?: boolean; disabled?: boolean; run(): void }
  /** board: a last entry under the groups, after a separator (the selection's "Another board…"). */
  | {
    kind: "groups"; key: string; label: string; icon: LucideIcon;
    groups: { id: string; name: string; color: string; current: boolean; run(): void }[];
    board?: { label: string; icon: LucideIcon; run(): void };
  }
  | { kind: "separator"; key: string };

/** The list both row menus draw: the ⋯ dropdown and the right-click menu. */
export function rowActions(item: Item, ctx: RowActionContext): RowAction[] {
  const groupsMenu = (label: string, groups: RowActionContext["moves"], board?: { label: string; icon: LucideIcon; run(): void }): RowAction => ({
    kind: "groups", key: "move", label, icon: ArrowRightLeftIcon, groups, board,
  });
  const separator: RowAction = { kind: "separator", key: "sep" };

  const subitem = item.parentId !== null;

  if (ctx.bulkCount > 1) {
    const count = itemsLabel(ctx.bulkCount, subitem ? "subitem" : "item");
    return [
      // Subitems move with their parent. One group: nowhere else on this board to go, so the entry goes straight to
      // the board move.
      ...(subitem ? [] : [ctx.moves.length > 1
        ? groupsMenu(`Move ${count} to`, ctx.moves.map((m) => ({ ...m, current: false })), { label: "Another board…", icon: SquareArrowRightIcon, run: ctx.moveToBoard })
        : { kind: "action", key: "board", label: `Move ${count} to board…`, icon: SquareArrowRightIcon, run: ctx.moveToBoard } satisfies RowAction]),
      { kind: "action", key: "duplicate", label: `Duplicate ${count}`, icon: CopyIcon, run: ctx.duplicate },
      separator,
      { kind: "action", key: "delete", label: `Delete ${count}`, icon: Trash2Icon, destructive: true, run: ctx.delete },
    ];
  }

  const steps = ctx.steps;
  const stepActions: RowAction[] = subitem || !steps ? [] : [
    { kind: "action", key: "up", label: "Move up", icon: ArrowUpIcon, disabled: !steps.up, run: () => steps.run(-1) },
    { kind: "action", key: "down", label: "Move down", icon: ArrowDownIcon, disabled: !steps.down, run: () => steps.run(1) },
  ];
  return [
    { kind: "action", key: "open", label: "Open", icon: PanelRightOpenIcon, run: ctx.open },
    { kind: "action", key: "rename", label: "Rename", icon: PencilIcon, run: ctx.rename },
    ...(subitem ? [] : [{ kind: "action", key: "duplicate", label: "Duplicate", icon: CopyIcon, run: ctx.duplicate } satisfies RowAction]),
    { kind: "action", key: "link", label: "Copy link", icon: Link2Icon, run: ctx.copyLink },
    ...stepActions,
    ...(subitem || ctx.moves.length < 2 ? [] : [groupsMenu(ctx.moveLabel, ctx.moves)]),
    // A subitem moves with its parent.
    ...(subitem ? [] : [{ kind: "action", key: "board", label: "Move to board…", icon: SquareArrowRightIcon, run: ctx.moveToBoard } satisfies RowAction]),
    separator,
    { kind: "action", key: "delete", label: "Delete", icon: Trash2Icon, destructive: true, run: ctx.delete },
  ];
}
