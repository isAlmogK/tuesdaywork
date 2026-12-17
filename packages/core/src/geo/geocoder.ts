/** A place found by search: Nominatim's display name and its coordinates. */
export interface Place { address: string; lat: number; lng: number }

/** Finds places for Location columns. nominatimGeocoder is the real one; tests pass a fake. */
export interface Geocoder { search(query: string): Promise<Place[]> }

export const DEFAULT_GEOCODER_URL = "https://nominatim.openstreetmap.org";
const USER_AGENT = "Tuesday (+https://tuesdaywork.com)";
const GAP_MS = 1000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 1000;
const TIMEOUT_MS = 5000;
/** Distinct searches that may wait behind the running one; more fail at once (callers hold a DB transaction). */
const MAX_WAITING = 3;

export interface NominatimOptions {
  /** A Nominatim server; TUESDAY_GEOCODER_URL in the web app. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** For tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Nominatim search, kept inside its usage policy: one request at a time from this server, at least a second apart,
 * with an identifying User-Agent. A query asked again within 24 hours (ignoring case and spacing) comes from memory,
 * and the same query asked while it is in flight shares that request. At most 3 searches wait behind the running one;
 * more fail at once. The limit is per server process: each instance has its own queue.
 */
export function nominatimGeocoder(opts: NominatimOptions = {}): Geocoder {
  const base = (opts.baseUrl || DEFAULT_GEOCODER_URL).replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const cache = new Map<string, { at: number; places: Place[] }>();
  const inFlight = new Map<string, Promise<Place[]>>();
  let queue: Promise<unknown> = Promise.resolve();
  let last = -Infinity;

  async function request(query: string): Promise<Place[]> {
    const wait = last + GAP_MS - now();
    if (wait > 0) await sleep(wait);
    last = now();
    const url = `${base}/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
    const res = await doFetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
    const rows = (await res.json()) as { display_name?: unknown; lat?: unknown; lon?: unknown }[];
    return rows.flatMap((r) => {
      const lat = Number(r.lat);
      const lng = Number(r.lon);
      return typeof r.display_name === "string" && Number.isFinite(lat) && Number.isFinite(lng)
        ? [{ address: r.display_name.slice(0, 500), lat, lng }] : [];
    });
  }

  return {
    async search(query) {
      const key = query.trim().replace(/\s+/g, " ").toLowerCase();
      const hit = cache.get(key);
      if (hit && now() - hit.at < CACHE_MS) return hit.places;
      const shared = inFlight.get(key);
      if (shared) return shared;
      if (inFlight.size > MAX_WAITING) throw new Error("Too many searches waiting");
      const run = queue.then(() => request(key)).then((places) => {
        cache.delete(key);
        cache.set(key, { at: now(), places });
        if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
        return places;
      }).finally(() => inFlight.delete(key));
      inFlight.set(key, run);
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
