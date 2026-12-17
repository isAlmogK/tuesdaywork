export type SheetBoard = { kind: "closed" } | { kind: "ready" } | { kind: "load"; boardId: string } | { kind: "missing" };

/**
 * Which board the My Work item sheet needs. A loaded board stays while the sheet is open, so items that are not in
 * My Work (a parent, a subitem made in the sheet) keep working; an item from My Work on another board switches boards.
 */
export function sheetBoard(itemId: string | null, boardIdFor: (itemId: string) => string | undefined, loadedBoardId: string | undefined): SheetBoard {
  if (!itemId) return { kind: "closed" };
  const boardId = boardIdFor(itemId) ?? loadedBoardId;
  if (!boardId) return { kind: "missing" };
  return boardId === loadedBoardId ? { kind: "ready" } : { kind: "load", boardId };
}
