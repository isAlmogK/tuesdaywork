// Calendar days as ISO strings (YYYY-MM-DD). Arithmetic runs in UTC so daylight saving never shifts a day.
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

function utc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function fromUtc(ms: number): string {
  const t = new Date(ms);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The local calendar day of a moment. */
export function toIsoDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The local midnight of a day, for date pickers. The inverse of toIsoDay. */
export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDays(iso: string, days: number): string {
  return fromUtc(utc(iso) + days * DAY_MS);
}

/** The Monday of the week that holds this day. */
export function weekStart(iso: string): string {
  const weekday = new Date(utc(iso)).getUTCDay(); // 0 = Sunday
  return addDays(iso, -((weekday + 6) % 7));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** "November 2026" for "2026-11" or any day in that month. */
export function formatMonth(isoOrMonth: string): string {
  return month.format(new Date(utc(`${isoOrMonth.slice(0, 7)}-01`)));
}
