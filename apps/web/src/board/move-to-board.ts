import type { BoardOption } from "@/my-work/board-picker";
import { itemsLabel } from "./table/selection";

/** items.moveToBoard moves one item per call, so a move stops at this many (as Duplicate does). */
export const MOVE_BOARD_LIMIT = 50;

/** The dialog's title: the one item by name, or the count. */
export function moveTitle(names: string[]): string {
  return names.length === 1 ? `Move “${names[0]}” to another board` : `Move ${itemsLabel(names.length)} to another board`;
}

/** The toast once items are on the other board. */
export function movedMessage(count: number, boardName: string): string {
  return count === 1 ? `Moved to ${boardName}` : `Moved ${itemsLabel(count)} to ${boardName}`;
}

/** Where an item can go: its own team's boards (core moves within one team), without the board it is on. */
export function otherBoards<B extends BoardOption>(boards: B[], teamId: string, boardId: string): B[] {
  return boards.filter((b) => b.teamId === teamId && b.id !== boardId);
}
