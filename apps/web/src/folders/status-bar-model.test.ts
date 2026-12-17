import { expect, test } from "vitest";
import type { StatusSummary } from "@/lib/types";
import { statusSegments, statusText } from "./status-bar-model";

const status: StatusSummary = {
  columnId: "c1",
  labels: [
    { id: "w", name: "Working on it", color: "orange", count: 2 },
    { id: "d", name: "Done", color: "green", count: 4 },
    { id: "s", name: "Stuck", color: "red", count: 0 },
  ],
  none: 2,
};

test("segments follow label order, skip empty labels and end with items without a status in gray", () => {
  expect(statusSegments(status)).toEqual([
    { key: "w", color: "orange", share: 0.25 },
    { key: "d", color: "green", share: 0.5 },
    { key: "none", color: "gray", share: 0.25 },
  ]);
});

test("no bar without a Status column or without items", () => {
  expect(statusSegments(null)).toBeNull();
  expect(statusSegments({ ...status, labels: status.labels.map((l) => ({ ...l, count: 0 })), none: 0 })).toBeNull();
});

test("the label reads every non-zero count", () => {
  expect(statusText(status)).toBe("Status: 2 Working on it, 4 Done, 2 without status");
  expect(statusText({ ...status, none: 0 })).toBe("Status: 2 Working on it, 4 Done");
});
