import { expect, test } from "vitest";
import { zoneList } from "./time-zones";

test("the zone list always has UTC and the current zone, once", () => {
  expect(zoneList("Europe/London", ["Africa/Abidjan", "Europe/London"])).toEqual(["UTC", "Europe/London", "Africa/Abidjan"]);
  expect(zoneList("UTC", [])).toEqual(["UTC"]);
});
