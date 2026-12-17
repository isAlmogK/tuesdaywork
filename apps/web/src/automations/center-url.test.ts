import { expect, test } from "vitest";
import { centerPatch, closePatch, readCenterUrl } from "./center-url";

const read = (search: string) => readCenterUrl(new URLSearchParams(search));

test("no automations parameter means the center is closed", () => {
  expect(read("")).toBeNull();
  expect(read("?view=kanban&item=i1")).toBeNull();
});

test("each section reads back, and history keeps its rule", () => {
  expect(read("?automations=rules")).toEqual({ section: "rules", ruleId: null });
  expect(read("?automations=recipes")).toEqual({ section: "recipes", ruleId: null });
  expect(read("?automations=history")).toEqual({ section: "history", ruleId: null });
  expect(read("?automations=history&automation=a1")).toEqual({ section: "history", ruleId: "a1" });
  expect(read("?automations=rules&automation=a1")).toEqual({ section: "rules", ruleId: null });
});

test("an unknown or empty value opens Rules", () => {
  expect(read("?automations=")).toEqual({ section: "rules", ruleId: null });
  expect(read("?automations=nope")).toEqual({ section: "rules", ruleId: null });
});

test("the patches set and clear both parameters", () => {
  expect(centerPatch("rules")).toEqual({ automations: "rules", automation: null });
  expect(centerPatch("history", "a1")).toEqual({ automations: "history", automation: "a1" });
  expect(centerPatch("recipes", "a1")).toEqual({ automations: "recipes", automation: null });
  expect(closePatch()).toEqual({ automations: null, automation: null });
});
