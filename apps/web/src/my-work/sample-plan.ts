import { addDays } from "@/lib/days";

/** The labels a new board's Status and Priority columns come with (core's column defaults). */
export type SampleStatus = "In Progress" | "Done" | "Stuck";
export type SamplePriority = "Critical" | "High" | "Medium" | "Low";

export interface SampleGroup { name: string; color: string }
export interface SampleItem { name: string; group: string; status: SampleStatus | null; priority: SamplePriority | null; due: string }

// Group colours skip the status hues (DESIGN.md): This week blue, Next up purple, Done gray.
const GROUPS: SampleGroup[] = [
  { name: "This week", color: "blue" },
  { name: "Next up", color: "purple" },
  { name: "Done", color: "gray" },
];

// An invented product launch. `in` is days from today: one task is overdue, one is due today, the done ones are past.
const ITEMS: (Omit<SampleItem, "due"> & { in: number })[] = [
  { name: "Write the launch announcement", group: "This week", status: "In Progress", priority: "High", in: 0 },
  { name: "Fix the sign-up bug", group: "This week", status: "Stuck", priority: "Critical", in: -1 },
  { name: "Book the demo recording", group: "This week", status: null, priority: "Medium", in: 2 },
  { name: "Draft the pricing page", group: "Next up", status: null, priority: "High", in: 6 },
  { name: "Plan the first webinar", group: "Next up", status: null, priority: "Medium", in: 9 },
  { name: "Collect three customer quotes", group: "Next up", status: null, priority: "Low", in: 12 },
  { name: "Choose the launch date", group: "Done", status: "Done", priority: "High", in: -5 },
  { name: "Set up the beta waitlist", group: "Done", status: "Done", priority: "Medium", in: -3 },
];

/** The sample board's groups and items, dated around `today` (an ISO day). */
export function samplePlan(today: string): { groups: SampleGroup[]; items: SampleItem[] } {
  return {
    groups: GROUPS.map((g) => ({ ...g })),
    items: ITEMS.map(({ in: offset, ...item }) => ({ ...item, due: addDays(today, offset) })),
  };
}

/** The calendar day at `now` in a time zone (an IANA name); UTC when there is none or it is unknown. My Work counts
 *  days the same way (the person's time zone in the team, else UTC). */
export function todayIn(now: Date, timeZone: string | null | undefined): string {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  }
  const part = (type: string) => fmt.formatToParts(now).find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
