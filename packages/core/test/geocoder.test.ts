import { expect, test } from "vitest";
import { nominatimGeocoder } from "../src/geo/geocoder.ts";

function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string>; at: number }[] = [];
  let clock = 0;
  const fetch = async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string>, at: clock });
    return new Response(JSON.stringify(body), { status });
  };
  const time = { now: () => clock, sleep: async (ms: number) => { clock += ms; } };
  return { fetch: fetch as typeof globalThis.fetch, calls, time };
}

const lisbon = [{ display_name: "Lisbon, Portugal", lat: "38.7077", lon: "-9.1365" }];

test("maps Nominatim results and sends the app's User-Agent", async () => {
  const f = fakeFetch(lisbon);
  const geo = nominatimGeocoder({ baseUrl: "https://geo.test/", fetch: f.fetch, ...f.time });
  expect(await geo.search("Lisbon")).toEqual([{ address: "Lisbon, Portugal", lat: 38.7077, lng: -9.1365 }]);
  // The query is sent normalised (lower case, single spaces), the same key the cache uses.
  expect(f.calls[0]!.url).toBe("https://geo.test/search?format=jsonv2&limit=5&q=lisbon");
  expect(f.calls[0]!.headers["User-Agent"]).toBe("Tuesday (+https://tuesdaywork.com)");
});

test("the same query (any case or spacing) comes from the cache", async () => {
  const f = fakeFetch(lisbon);
  const geo = nominatimGeocoder({ fetch: f.fetch, ...f.time });
  await geo.search("Lisbon");
  await geo.search("  lisbon ");
  expect(f.calls).toHaveLength(1);
});

test("requests are at least one second apart", async () => {
  const f = fakeFetch(lisbon);
  const geo = nominatimGeocoder({ fetch: f.fetch, ...f.time });
  await Promise.all([geo.search("a1"), geo.search("b2"), geo.search("c3")]);
  expect(f.calls.map((c) => c.at)).toEqual([0, 1000, 2000]);
});

test("the same query asked again while the first is in flight shares one request", async () => {
  const f = fakeFetch(lisbon);
  const geo = nominatimGeocoder({ fetch: f.fetch, ...f.time });
  const [a, b] = await Promise.all([geo.search("Lisbon"), geo.search(" LISBON ")]);
  expect(f.calls).toHaveLength(1);
  expect(a).toEqual([{ address: "Lisbon, Portugal", lat: 38.7077, lng: -9.1365 }]);
  expect(b).toEqual(a);
});

test("more than 3 searches waiting behind the running one fail at once, and the queue recovers", async () => {
  const f = fakeFetch(lisbon);
  const geo = nominatimGeocoder({ fetch: f.fetch, ...f.time });
  const results = await Promise.allSettled(["q1", "q2", "q3", "q4", "q5", "q6"].map((q) => geo.search(q)));
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "fulfilled", "rejected", "rejected"]);
  expect(f.calls).toHaveLength(4);
  expect(await geo.search("q7")).toHaveLength(1);
  expect(f.calls).toHaveLength(5);
});

test("a failed request throws and is not cached", async () => {
  const f = fakeFetch({ error: "busy" }, 503);
  const geo = nominatimGeocoder({ fetch: f.fetch, ...f.time });
  await expect(geo.search("Lisbon")).rejects.toThrow();
  await expect(geo.search("Lisbon")).rejects.toThrow();
  expect(f.calls).toHaveLength(2);
});
