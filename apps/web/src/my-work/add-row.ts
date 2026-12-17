// The inline add row under My Work's sections (section 2;
// chips in 2026-12-01-tuesday-my-work-add-and-focus-design.md, section 4).

import { isTitledPriority } from "@/columns/shared/done";
import type { Column } from "@/lib/types";

export interface SectionDefaults { date: string | null; boardId: string | null; teamId: string | null }

const DAY_MS = 86_400_000;
const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const addDays = (iso: string, n: number) => new Date(utc(iso) + n * DAY_MS).toISOString().slice(0, 10);
/** 0 = Monday … 6 = Sunday, as in packages/core/src/my-work/days.ts. */
const weekday = (iso: string) => (new Date(utc(iso)).getUTCDay() + 6) % 7;

const none = { date: null, boardId: null, teamId: null };

/** What a section's add row fills in, or null when the section has no add row. */
export function sectionDefaults(sectionKey: string, today: string): SectionDefaults | null {
  if (sectionKey === "date:today") return { ...none, date: today };
  if (sectionKey === "date:this_week") {
    const friday = addDays(today, 4 - weekday(today));
    return { ...none, date: friday > today ? friday : addDays(today, 6 - weekday(today)) };
  }
  if (sectionKey === "date:next_week") return { ...none, date: addDays(today, 7 - weekday(today) + 4) };
  if (sectionKey === "date:later" || sectionKey === "date:no_date") return { ...none };
  if (sectionKey.startsWith("board:")) return { ...none, boardId: sectionKey.slice("board:".length) };
  if (sectionKey.startsWith("team:") && sectionKey !== "team:calendar") return { ...none, teamId: sectionKey.slice("team:".length) };
  return null;
}

/** My Work's date bucket for a date: the same rule as bucketOf in packages/core/src/my-work/buckets.ts. */
export function sectionOfDate(date: string | null, today: string) {
  if (!date) return "no_date" as const;
  if (date < today) return "overdue" as const;
  if (date === today) return "today" as const;
  const sunday = addDays(today, 6 - weekday(today));
  if (date <= sunday) return "this_week" as const;
  if (date <= addDays(sunday, 7)) return "next_week" as const;
  return "later" as const;
}

const SECTION_LABEL = { overdue: "Overdue", today: "Today", this_week: "This week", next_week: "Next week", later: "Later", no_date: "Without a date" };
const SHORT = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** The date chip's text. */
export function chipDate(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return SHORT.format(new Date(utc(date)));
}

/** The confirmation after adding: the board, the date, and the section when it isn't the one the row is in. */
export function addedMessage({ boardName, date, today, sectionKey }: { boardName: string; date: string | null; today: string; sectionKey: string }): string {
  const due = date ? `, due ${date === today ? "today" : chipDate(date, today)}` : "";
  const landed = sectionOfDate(date, today);
  const elsewhere = sectionKey.startsWith("date:") && sectionKey !== `date:${landed}` ? `, in ${SECTION_LABEL[landed]}` : "";
  return `Added to ${boardName}${due}${elsewhere}`;
}

/** The preferred board when it's listed, else the first. */
export function pickBoard<B extends { id: string }>(boards: B[], preferred: string | null): B | undefined {
  return boards.find((b) => b.id === preferred) ?? boards[0];
}

const first = (cols: Column[], keep: (c: Column) => boolean) =>
  cols.filter((c) => c.scope === "item" && keep(c)).sort((a, b) => a.position - b.position)[0];

/** The add row's Status and Priority chips: the board's columns My Work shows (the rule in core's assignment.ts). */
export function chipColumns(columns: Column[]): { status?: Column; priority?: Column } {
  return {
    status: first(columns, (c) => c.type === "status" && !isTitledPriority(c)),
    priority: first(columns, (c) => c.type === "priority") ?? first(columns, isTitledPriority),
  };
}

type ChipPick = { column: Column; value: string | null } | undefined;
/** quickAdd's `values` from the chips: only what was picked, keyed by column id. */
export function chipValues(picks: { status?: ChipPick; priority?: ChipPick }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of [picks.status, picks.priority]) if (p && p.value) out[p.column.id] = p.value;
  return out;
}

/** The add row's Board and Date chips: filled once they hold a value (the neutral fill, so it reads as chosen),
 *  an outline with muted text while empty. Status and Priority chips take their label's colour instead (LabelChip). */
export function chipClass(set: boolean): string {
  const base = "flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-11";
  return set
    ? `${base} border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80`
    : `${base} border-input text-muted-foreground hover:bg-muted`;
}
