/** A priority column, or a Status column titled "Priority" (boards copied from monday): drawn soft, not solid. */
export function isPriorityLike(column: { type: string; title: string }): boolean {
  return column.type === "priority" || (column.type === "status" && column.title.trim().toLowerCase() === "priority");
}
