import { expect, test } from "vitest";
import { addLabel, labelRank, moveLabelTo, nextGroupColor, nextLabelColor, readLabels, removeLabel, sameIds, toggleId, updateLabel, withDoneLabels, withHoldLabels, withLabels, chosenHoldIds } from "./labels";

const labels = [
  { id: "a", name: "Working on it", color: "orange" },
  { id: "b", name: "Done", color: "green" },
];

test("readLabels keeps well-formed labels only", () => {
  expect(readLabels({ labels: [...labels, { id: 1 }, "x"] })).toEqual(labels);
  expect(readLabels({ options: labels }, "options")).toEqual(labels);
  expect(readLabels({})).toEqual([]);
});

test("labels are added, renamed, recolored and removed without mutation", () => {
  const added = addLabel(labels, "  Stuck ", "red", "c");
  expect(added.at(-1)).toEqual({ id: "c", name: "Stuck", color: "red" });
  expect(updateLabel(added, "c", { name: "Blocked" }).at(-1)?.name).toBe("Blocked");
  expect(updateLabel(added, "c", { color: "purple" }).at(-1)?.color).toBe("purple");
  expect(removeLabel(added, "a").map((l) => l.id)).toEqual(["b", "c"]);
  expect(labels).toHaveLength(2);
});

test("nextLabelColor picks the first unused color", () => {
  expect(nextLabelColor([])).toBe("blue");
  expect(nextLabelColor([{ color: "gray" }, { color: "blue" }])).toBe("green");
});

test("nextGroupColor never picks a status colour (green, orange, red)", () => {
  expect(nextGroupColor([])).toBe("blue");
  // An existing green "Done" group keeps its colour; the next group skips green, orange and red.
  expect(nextGroupColor([{ color: "blue" }, { color: "green" }])).toBe("purple");
  expect(nextGroupColor([{ color: "blue" }, { color: "purple" }, { color: "teal" }])).toBe("indigo");
  const all = ["blue", "purple", "teal", "indigo", "pink", "gray"].map((color) => ({ color }));
  expect(nextGroupColor(all)).toBe("blue");
  // Boards with any number of groups, status colours among them, still get a non-status colour.
  for (let n = 0; n < 20; n++) {
    const groups = Array.from({ length: n }, (_, i) => ({ color: ["green", "orange", "red", "blue"][i % 4]! }));
    expect(["green", "orange", "red"]).not.toContain(nextGroupColor(groups));
  }
});

test("labelRank follows label order; unknown ids have no rank", () => {
  expect(labelRank(labels, "b")).toBe(1);
  expect(labelRank(labels, "zzz")).toBeNull();
  expect(labelRank(labels, undefined)).toBeNull();
});

test("toggleId adds or removes an id", () => {
  expect(toggleId(["a"], "b")).toEqual(["a", "b"]);
  expect(toggleId(["a", "b"], "a")).toEqual(["b"]);
});

test("moveLabelTo moves a label from one index to another (a drag), and ignores a drop in place or out of range", () => {
  const three = [...labels, { id: "c", name: "Stuck", color: "red" }];
  expect(moveLabelTo(three, 0, 2).map((l) => l.id)).toEqual(["b", "c", "a"]);
  expect(moveLabelTo(three, 2, 0).map((l) => l.id)).toEqual(["c", "a", "b"]);
  expect(moveLabelTo(three, 1, 9).map((l) => l.id)).toEqual(["a", "c", "b"]);
  expect(moveLabelTo(three, 1, 1)).toBe(three);
  expect(moveLabelTo(three, 5, 0)).toBe(three);
  expect(three.map((l) => l.id)).toEqual(["a", "b", "c"]);
});

test("withLabels drops a doneLabelId whose label was removed", () => {
  expect(withLabels({ labels, doneLabelId: "b" }, [labels[0]!])).toEqual({ labels: [labels[0]] });
  expect(withLabels({ labels, doneLabelId: "b" }, labels)).toEqual({ labels, doneLabelId: "b" });
  expect(withLabels({ options: [] }, labels, "options")).toEqual({ options: labels });
});

test("withLabels drops removed labels from holdLabelIds, keeping an empty list", () => {
  expect(withLabels({ labels, holdLabelIds: ["a", "b"] }, [labels[0]!])).toEqual({ labels: [labels[0]], holdLabelIds: ["a"] });
  expect(withLabels({ labels, holdLabelIds: ["b"] }, [labels[0]!])).toEqual({ labels: [labels[0]], holdLabelIds: [] });
  expect(withLabels({ labels, holdLabelIds: ["a"] }, labels)).toEqual({ labels, holdLabelIds: ["a"] });
  expect(withLabels({ labels }, [labels[0]!])).toEqual({ labels: [labels[0]] });
});

test("on-hold labels: the chosen ids, else the default names; withHoldLabels keeps label order", () => {
  const held = [...labels, { id: "h", name: " On Hold ", color: "gray" }, { id: "w", name: "waiting", color: "blue" }];
  expect(chosenHoldIds({ labels: held })).toEqual(["h", "w"]);
  // Stuck is a default on-hold name, so its box starts ticked.
  expect(chosenHoldIds({ labels: [...held, { id: "s", name: "Stuck", color: "red" }] })).toEqual(["h", "w", "s"]);
  expect(chosenHoldIds({ labels: held, holdLabelIds: ["a"] })).toEqual(["a"]);
  expect(chosenHoldIds({ labels: held, holdLabelIds: [] })).toEqual([]);
  expect(withHoldLabels({ labels: held }, ["w", "a"])).toEqual({ labels: held, holdLabelIds: ["a", "w"] });
  expect(withHoldLabels({ labels: held, holdLabelIds: ["a"] }, [])).toEqual({ labels: held, holdLabelIds: [] });
});

test("withDoneLabels sets the done labels in label order and drops the older doneLabelId", () => {
  expect(withDoneLabels({ labels }, ["b", "a"])).toEqual({ labels, doneLabelIds: ["a", "b"] });
  expect(withDoneLabels({ labels, doneLabelId: "b" }, ["a"])).toEqual({ labels, doneLabelIds: ["a"] });
  expect(withDoneLabels({ labels, doneLabelIds: ["a"] }, [])).toEqual({ labels, doneLabelIds: [] });
});

test("withLabels drops removed labels from doneLabelIds, keeping an empty list", () => {
  expect(withLabels({ labels, doneLabelIds: ["a", "b"] }, [labels[0]!])).toEqual({ labels: [labels[0]], doneLabelIds: ["a"] });
  expect(withLabels({ labels, doneLabelIds: ["b"] }, [labels[0]!])).toEqual({ labels: [labels[0]], doneLabelIds: [] });
  expect(withLabels({ labels, doneLabelIds: ["b"] }, labels)).toEqual({ labels, doneLabelIds: ["b"] });
});

test("sameIds ignores order and spots any difference", () => {
  expect(sameIds([], [])).toBe(true);
  expect(sameIds(["a", "b"], ["b", "a"])).toBe(true);
  expect(sameIds(["a"], ["a", "b"])).toBe(false);
  expect(sameIds(["a", "b"], ["a", "c"])).toBe(false);
});
