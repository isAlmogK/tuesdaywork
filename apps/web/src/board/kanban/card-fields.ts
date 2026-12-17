/** A kanban card's small fields: the first People and the first Date column among the visible columns. */
export function cardFields<C extends { type: string }>(visibleColumns: C[]): { people?: C; date?: C } {
  return { people: visibleColumns.find((c) => c.type === "people"), date: visibleColumns.find((c) => c.type === "date") };
}
