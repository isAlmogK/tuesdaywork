/** The columns subitemInput reads: a board's columns from My Work (both scopes). */
export interface SubitemColumn { id: string; scope: string; type: string; position: number }

/**
 * items.create's input for a subitem added from a My Work row: on the parent's board, in its group, and assigned to
 * me through the first People column of the board's subitems. assigned is false when there is none.
 */
export function subitemInput(parent: { id: string; boardId: string; groupId: string }, columns: readonly SubitemColumn[], me: string, name: string) {
  const people = columns.filter((c) => c.scope === "subitem" && c.type === "people").sort((a, b) => a.position - b.position)[0];
  const input = { boardId: parent.boardId, groupId: parent.groupId, parentId: parent.id, name };
  return people ? { input: { ...input, values: { [people.id]: [me] } }, assigned: true } : { input, assigned: false };
}
