import { expect, it } from "vitest";
import type { Column } from "@/lib/types";
import { rollupDateView } from "./rollup-date";

const rollup = { id: "r", boardId: "b", scope: "item", type: "rollup", title: "Timeline", position: 1, settings: { function: "span" } } as unknown as Column;

it("draws a range rollup as a Timeline and a day rollup as a Date, from the item's date and dateStart", () => {
  expect(rollupDateView({ date: "2026-12-04", dateStart: "2026-12-01" }, rollup)).toEqual({
    column: { ...rollup, type: "timeline", settings: {} }, value: { from: "2026-12-01", to: "2026-12-04" },
  });
  expect(rollupDateView({ date: "2026-12-04", dateStart: null }, rollup)).toEqual({
    column: { ...rollup, type: "date", settings: {} }, value: { date: "2026-12-04" },
  });
});

it("gives nothing without a date, and for columns that aren't rollups", () => {
  expect(rollupDateView({ date: null, dateStart: null }, rollup)).toBeNull();
  expect(rollupDateView({ date: "2026-12-04", dateStart: null }, { ...rollup, type: "date" } as Column)).toBeNull();
});
