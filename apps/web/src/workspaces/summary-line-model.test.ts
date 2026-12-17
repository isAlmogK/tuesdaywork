import { expect, test } from "vitest";
import { summaryLine } from "./summary-line-model";

const base = { boards: 6, items: 128, withStatus: 100, done: 64, overdue: 7, dueThisWeek: 12, stuck: 3 };

test("the full sentence, with overdue and stuck as alarms", () => {
  expect(summaryLine(base)).toEqual({
    donePercent: 64,
    bar: { done: 0.64, stuck: 0.03 },
    parts: [
      { text: "128 items in 6 boards", alarm: false },
      { text: "7 overdue", alarm: true },
      { text: "12 due this week", alarm: false },
      { text: "3 stuck", alarm: true },
    ],
    label: "64% done, 3 stuck",
  });
});

test("zero counts are left out; singulars; the percent rounds", () => {
  const line = summaryLine({ boards: 1, items: 1, withStatus: 3, done: 2, overdue: 0, dueThisWeek: 0, stuck: 0 });
  expect(line.parts).toEqual([{ text: "1 item in 1 board", alarm: false }]);
  expect(line.donePercent).toBe(67);
  expect(line.label).toBe("67% done");
});

test("no board with a Status column: no percent and no bar", () => {
  const line = summaryLine({ ...base, withStatus: 0, done: 0, stuck: 0 });
  expect(line).toMatchObject({ donePercent: null, bar: null, label: null });
});
