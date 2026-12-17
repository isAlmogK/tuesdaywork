import { beforeEach, expect, test } from "vitest";
import { fakeGeocoder } from "./fake-geocoder.ts";
import { createTestAccount } from "./helpers.ts";

beforeEach(() => fakeGeocoder.reset());

test("locations.search returns at most five places", async () => {
  const a = await createTestAccount();
  fakeGeocoder.places = Array.from({ length: 7 }, (_, i) => ({ address: `Place ${i}`, lat: i, lng: i }));
  const { results } = await a.call("locations.search", { query: "  Lisbon  " });
  expect(results).toHaveLength(5);
  expect(fakeGeocoder.queries).toEqual(["Lisbon"]);
});

test("a failing search is unavailable with copy that says the address can still be saved", async () => {
  const a = await createTestAccount();
  fakeGeocoder.fail = true;
  await expect(a.call("locations.search", { query: "Lisbon" })).rejects.toMatchObject({
    code: "unavailable", message: "Search isn't available right now. You can still save the address as typed.",
  });
});

test("a query needs at least two characters", async () => {
  const a = await createTestAccount();
  await expect(a.call("locations.search", { query: "L" })).rejects.toMatchObject({ code: "invalid" });
});
