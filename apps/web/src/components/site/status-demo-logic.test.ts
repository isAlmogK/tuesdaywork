import { expect, test } from "vitest";
import { nextStatus, summary } from "./status-demo-logic";

test("a status cell cycles In Progress, Done, Stuck and back", () => {
  expect(nextStatus("In Progress")).toBe("Done");
  expect(nextStatus("Done")).toBe("Stuck");
  expect(nextStatus("Stuck")).toBe("In Progress");
});

test("the summary bar gives each status its share, in order, skipping empty ones", () => {
  expect(summary(["Done", "Done", "Stuck", "In Progress"])).toEqual([
    { status: "In Progress", share: 0.25 },
    { status: "Done", share: 0.5 },
    { status: "Stuck", share: 0.25 },
  ]);
  expect(summary(["Done", "Done"])).toEqual([{ status: "Done", share: 1 }]);
  expect(summary([])).toEqual([]);
});
