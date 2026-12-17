import { expect, test } from "vitest";
import { finalState, stateAt } from "./script";
import { AUTOMATION_INITIAL, AUTOMATION_STEPS } from "./automation-logic";
import { FORM_FIELDS, FORM_INITIAL, FORM_STEPS } from "./form-logic";
import { KANBAN_INITIAL, KANBAN_STEPS, laneCounts } from "./kanban-logic";

test("the automation flips the status, then moves the row, then notifies, in that order", () => {
  expect(stateAt(AUTOMATION_INITIAL, AUTOMATION_STEPS, 1000)).toEqual({ flipped: true, moved: false, notified: false });
  expect(stateAt(AUTOMATION_INITIAL, AUTOMATION_STEPS, 2000)).toEqual({ flipped: true, moved: true, notified: false });
  expect(finalState(AUTOMATION_INITIAL, AUTOMATION_STEPS)).toEqual({ flipped: true, moved: true, notified: true });
});

test("the form fills each field, submits, and adds a row", () => {
  expect(finalState(FORM_INITIAL, FORM_STEPS)).toEqual({ filled: FORM_FIELDS.length, submitted: true, added: true });
});

test("the kanban card ends in Done and the lane counts follow", () => {
  expect(laneCounts(KANBAN_INITIAL)).toEqual({ "In Progress": 3, Done: 2 });
  const end = finalState(KANBAN_INITIAL, KANBAN_STEPS);
  expect(end.lane).toBe("Done");
  expect(laneCounts(end)).toEqual({ "In Progress": 2, Done: 3 });
});
