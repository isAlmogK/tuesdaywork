/** The comment bubble's accessible name and tooltip: an invitation with no updates, else the count. */
export function commentLabel(count: number): string {
  if (count === 0) return "Add an update";
  return count === 1 ? "1 update" : `${count} updates`;
}
