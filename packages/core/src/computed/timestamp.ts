// Timestamps written to Created / Last updated columns (API and import). No imports: see index.ts.

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?)?$/i;

/**
 * An ISO date-time with a zone, monday's `YYYY-MM-DD HH:MM:SS UTC`, a date-time without a zone (read as UTC) or a
 * date alone (midnight UTC), as an ISO string. Null when it isn't one of those or isn't a real date.
 */
export function parseTimestamp(raw: string): string | null {
  const m = DATE_TIME.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, h = "00", mi = "00", s = "00", frac = "", zone = "Z"] = m;
  const year = Number(y), month = Number(mo), day = Number(d);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
  const upper = zone.toUpperCase();
  const offset = upper === "Z" || upper === "UTC" || upper === "GMT" ? "Z" : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
  const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}${frac.slice(0, 4)}${offset}`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}
