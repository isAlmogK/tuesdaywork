import { expect, test } from "vitest";
import { subitemInput } from "./add-subitem";

const parent = { id: "p1", boardId: "b1", groupId: "g1" };
const col = (id: string, type: string, scope: string, position: number) => ({ id, type, scope, position });

test("puts the subitem under its parent and assigns me through the first subitem People column", () => {
  const columns = [col("owner", "people", "item", 0), col("helper", "people", "subitem", 2), col("sub-owner", "people", "subitem", 1)];
  expect(subitemInput(parent, columns, "me", "Draft outline")).toEqual({
    input: { boardId: "b1", groupId: "g1", parentId: "p1", name: "Draft outline", values: { "sub-owner": ["me"] } },
    assigned: true,
  });
});

test("without a subitem People column it adds the subitem unassigned", () => {
  expect(subitemInput(parent, [col("owner", "people", "item", 0), col("status", "status", "subitem", 0)], "me", "Draft outline")).toEqual({
    input: { boardId: "b1", groupId: "g1", parentId: "p1", name: "Draft outline" },
    assigned: false,
  });
});
