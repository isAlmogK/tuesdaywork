// packages/core/src/my-work/days.ts
// Calendar days are ISO strings (YYYY-MM-DD). Day arithmetic runs in UTC so daylight saving never shifts a day.
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
};
const fromUtc = (ms: number) => {
  const t = new Date(ms);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function parts(now: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const get = (type: string) => Number(fmt.formatToParts(now).find((p) => p.type === type)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") };
}

export function localDay(now: Date, timeZone: string): string {
  const p = parts(now, timeZone);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function localHour(now: Date, timeZone: string): number {
  return parts(now, timeZone).h;
}

export const addDays = (iso: string, n: number) => fromUtc(utc(iso) + n * DAY_MS);
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 4" for 2026-12-04. */
export const shortDay = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
/** 0 = Monday … 6 = Sunday. */
export const weekday = (iso: string) => (new Date(utc(iso)).getUTCDay() + 6) % 7;

/** The instant when it is `hour`:00 on `day` in `timeZone`. */
export function zonedTime(day: string, hour: number, timeZone: string): Date {
  const guess = utc(day) + hour * 3_600_000;
  // The zone's offset at the guess, applied once and checked once (enough outside the DST gap hour).
  const offset = (ms: number) => {
    const p = parts(new Date(ms), timeZone);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - ms;
  };
  const first = guess - offset(guess);
  return new Date(guess - offset(first));
}
