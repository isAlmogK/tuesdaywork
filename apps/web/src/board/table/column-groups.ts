const ESSENTIALS: readonly string[] = ["text", "status", "people", "date", "numbers", "priority"];
const COMPUTED: readonly string[] = ["formula", "rollup", "created", "last_updated", "item_id"];

/** The Add column menu's three groups. Essentials and Computed keep a fixed order; More keeps the given order. */
export function groupColumnTypes<T extends string>(types: T[]): { title: "Essentials" | "More" | "Computed"; types: T[] }[] {
  const groups = [
    { title: "Essentials" as const, types: types.filter((t) => ESSENTIALS.includes(t)).sort((a, b) => ESSENTIALS.indexOf(a) - ESSENTIALS.indexOf(b)) },
    { title: "More" as const, types: types.filter((t) => !ESSENTIALS.includes(t) && !COMPUTED.includes(t)) },
    { title: "Computed" as const, types: types.filter((t) => COMPUTED.includes(t)).sort((a, b) => COMPUTED.indexOf(a) - COMPUTED.indexOf(b)) },
  ];
  return groups.filter((g) => g.types.length > 0);
}

/** What each type is for, in muted text after its name in the Add column menu. */
export const COLUMN_HINTS: Record<string, string> = {
  text: "Notes and names", status: "Where the work stands", people: "Who owns it", date: "A day or deadline",
  numbers: "Amounts and counts", priority: "How urgent it is", timeline: "A start and an end", dropdown: "One of your options",
  tags: "Free-form labels", checkbox: "Done or not", link: "A web address", email: "An email address", phone: "A phone number",
  long_text: "Longer notes", files: "Attachments", rating: "One to five stars", progress: "A percentage bar",
  location: "A place on the map", doc: "A Tuesday doc", formula: "Worked out from columns", rollup: "Summed from subitems",
  created: "When it was made", last_updated: "When it last changed", item_id: "A short number",
  goal: "Progress that fills itself from your boards",
};

/** The types whose name or hint holds the query, ignoring case; a blank query keeps them all. */
export function searchColumnTypes<T extends string>(types: T[], query: string, label: (type: T) => string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return types;
  return types.filter((t) => `${label(t)} ${COLUMN_HINTS[t] ?? ""}`.toLowerCase().includes(q));
}
