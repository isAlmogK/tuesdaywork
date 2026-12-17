/** The tooltip on a My Work slot the item's board (or its subitems) has no column for. */
export function missingColumnText(kind: "Status" | "Date" | "Priority", boardName: string, subitem: boolean): string {
  return subitem ? `Subitems on ${boardName} have no ${kind} column` : `${boardName} has no ${kind} column`;
}
