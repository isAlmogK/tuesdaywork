export const DEFAULT_RATING_MAX = 5;

/** The column's number of stars: settings.max from 5 to 10, else 5 (core's default). */
export function ratingMax(settings: Record<string, unknown>): number {
  const max = settings.max;
  return typeof max === "number" && Number.isInteger(max) && max >= 5 && max <= 10 ? max : DEFAULT_RATING_MAX;
}

/** A digit key while the rating editor is open: 1 up to max (9 at most) sets it, 0 clears, anything else is ignored. */
export function ratingFromKey(key: string, max: number = DEFAULT_RATING_MAX): number | null | undefined {
  if (!/^[0-9]$/.test(key)) return undefined;
  const n = Number(key);
  if (n === 0) return null;
  return n <= max ? n : undefined;
}
