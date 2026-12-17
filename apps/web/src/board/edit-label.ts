/**
 * What ⌘Z says it undid for a board edit ("Undid: changed Status on Press kit"). `item` is the item before the edit;
 * `columnTitle` is the title of the one column changed, when only one is.
 */
export function editLabel(
  item: { name: string },
  patch: { name?: string; values?: Record<string, unknown>; groupId?: string },
  columnTitle?: string,
): string {
  if (patch.groupId !== undefined) return `moved ${item.name}`;
  const changed = Object.keys(patch.values ?? {}).length + (patch.name !== undefined ? 1 : 0);
  if (changed > 1) return `changed ${changed} values on ${item.name}`;
  if (patch.name !== undefined) return `renamed ${item.name}`;
  return columnTitle ? `changed ${columnTitle} on ${item.name}` : `changed a value on ${item.name}`;
}
