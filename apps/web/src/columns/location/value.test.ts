import { expect, test } from "vitest";
import { isLocation, osmUrl, typedLocation } from "./value";

test("recognises stored locations", () => {
  expect(isLocation({ address: "Lisbon" })).toBe(true);
  expect(isLocation({ address: "" })).toBe(false);
  expect(isLocation("Lisbon")).toBe(false);
});

test("an OpenStreetMap link: the pin when there are coordinates, a search otherwise", () => {
  expect(osmUrl({ address: "Lisbon", lat: 38.7077, lng: -9.1365 }))
    .toBe("https://www.openstreetmap.org/?mlat=38.7077&mlon=-9.1365#map=16/38.7077/-9.1365");
  expect(osmUrl({ address: "Rua Augusta 1, Lisbon" }))
    .toBe("https://www.openstreetmap.org/search?query=Rua%20Augusta%201%2C%20Lisbon");
});

test("a typed address is trimmed; empty is no value", () => {
  expect(typedLocation("  Lisbon ")).toEqual({ address: "Lisbon" });
  expect(typedLocation("   ")).toBeNull();
  expect(typedLocation("x".repeat(600))!.address).toHaveLength(500);
});
