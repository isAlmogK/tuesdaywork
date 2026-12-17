import { expect, test } from "vitest";
import { capList, countsLine, joinCapped, percent, plural } from "./progress";

test("progress and counts read well", () => {
  expect([percent(0, 0), percent(50, 200), percent(201, 200)]).toEqual([0, 25, 100]);
  expect([plural(1, "item"), plural(3, "item"), plural(1200, "row")]).toEqual(["1 item", "3 items", "1,200 rows"]);
  expect(countsLine({ items: 3, subitems: 0 }, 1)).toBe("3 items in 1 group");
  expect(countsLine({ items: 4, subitems: 3 }, 2)).toBe("4 items and 3 subitems in 2 groups");
});

test("preview lists show 20 entries, then how many more", () => {
  const many = Array.from({ length: 1225 }, (_, i) => `e${i}`);
  expect(capList(many)).toEqual({ shown: many.slice(0, 20), more: 1205 });
  expect(capList(["a", "b"])).toEqual({ shown: ["a", "b"], more: 0 });
  expect(joinCapped(["a", "b"], ", ")).toBe("a, b");
  expect(joinCapped(many, ", ")).toBe(`${many.slice(0, 20).join(", ")}, …and 1,205 more`);
  expect(joinCapped(Array.from({ length: 21 }, (_, i) => `${i}`), "; ")).toMatch(/; 19; …and 1 more$/);
});
