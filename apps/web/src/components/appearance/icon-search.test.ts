import { APPEARANCE_ICONS } from "@tuesday/core/appearance";
import { expect, test } from "vitest";
import { ICON_KEYWORDS, filterIcons } from "./icon-search";

test("an empty query shows every icon", () => {
  expect(filterIcons("  ")).toEqual([...APPEARANCE_ICONS]);
});

test("matches parts of names, any case, with spaces as dashes", () => {
  expect(filterIcons("Rock")).toEqual(["rocket"]);
  expect(filterIcons("chart")).toEqual(["chart-column", "chart-pie", "chart-line"]);
  expect(filterIcons("message square")).toEqual(["message-square"]);
  expect(filterIcons("zzz")).toEqual([]);
});

test("keywords find icons by area, in the list's order", () => {
  expect(filterIcons("money")).toEqual(expect.arrayContaining(["dollar-sign", "piggy-bank", "banknote"]));
  expect(filterIcons("Legal")).toEqual(["file-text", "scale", "gavel", "signature"]);
  expect(filterIcons("hiring")).toContain("user-plus");
  expect(filterIcons("dev")).toEqual(expect.arrayContaining(["code", "terminal", "git-branch"]));
  const support = filterIcons("support");
  expect(support).toEqual([...support].sort((a, b) => APPEARANCE_ICONS.indexOf(a) - APPEARANCE_ICONS.indexOf(b)));
});

test("a keyword matches from its start, so short queries don't match inside words", () => {
  expect(filterIcons("ance")).toEqual([]);
});

test("every keyword points at curated icons", () => {
  for (const [word, names] of Object.entries(ICON_KEYWORDS)) {
    for (const name of names) expect(APPEARANCE_ICONS as readonly string[], `${word}: ${name}`).toContain(name);
  }
});
