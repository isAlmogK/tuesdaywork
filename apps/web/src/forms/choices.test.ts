import { expect, test } from "vitest";
import { addLabel, moveLabelTo, removeLabel } from "@/columns/shared/labels";
import { editChoices } from "./choices";

const options = [{ id: "o1", name: "Paper", color: "blue" }, { id: "o2", name: "Excel", color: "green" }, { id: "o3", name: "Other", color: "pink" }];
const dropdown = { type: "dropdown", settings: { options, multiple: true, width: 240 } };
const labels = [{ id: "l1", name: "Waiting", color: "blue" }, { id: "l2", name: "Done", color: "green" }];
const status = { type: "status", settings: { labels, doneLabelIds: ["l2"], holdLabelIds: ["l1"], width: 180 } };

// updateColumn sends every key left out as null (removed), so each edit must carry the column's whole settings:
// adding "Nothing" to a dropdown once dropped `multiple` and failed with "Invalid settings for a dropdown column".
test("adding a choice keeps the column's other settings", () => {
  expect(editChoices(dropdown, (o) => addLabel(o, "Nothing", "red", "o4"))).toEqual({
    options: [...options, { id: "o4", name: "Nothing", color: "red" }], multiple: true, width: 240,
  });
  expect(editChoices(status, (l) => addLabel(l, "Stuck", "red", "l3"))).toEqual({
    labels: [...labels, { id: "l3", name: "Stuck", color: "red" }], doneLabelIds: ["l2"], holdLabelIds: ["l1"], width: 180,
  });
});

test("removing a choice drops it from the done and on-hold lists too", () => {
  expect(editChoices(dropdown, (o) => removeLabel(o, "o2"))).toEqual({ options: [options[0], options[2]], multiple: true, width: 240 });
  expect(editChoices(status, (l) => removeLabel(l, "l2"))).toEqual({ labels: [labels[0]], doneLabelIds: [], holdLabelIds: ["l1"], width: 180 });
});

test("moving a choice reorders it and keeps the rest", () => {
  expect(editChoices(dropdown, (o) => moveLabelTo(o, 2, 0))).toEqual({ options: [options[2], options[0], options[1]], multiple: true, width: 240 });
});
