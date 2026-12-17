import { describe, expect, test } from "vitest";
import { applyWorkspacePlan, planWorkspaceDrop, planWorkspaceStep, sortWorkspaces, type OrderedWorkspace } from "./workspace-order";

const T = (n: number) => `2026-11-0${n}T00:00:00.000Z`;
const w = (id: string, position: number, created = 1): OrderedWorkspace => ({ id, position, createdAt: T(created) });
const ids = (list: OrderedWorkspace[]) => sortWorkspaces(list).map((x) => x.id);

describe("workspace order", () => {
  test("sorts by position, then the older one", () => {
    expect(ids([w("C", 2, 1), w("B", 1, 2), w("A", 1, 1)])).toEqual(["A", "B", "C"]);
  });

  test("a drop between two neighbours takes the midpoint", () => {
    const list = [w("A", 1), w("B", 2), w("C", 3)];
    expect(planWorkspaceDrop(list, "C", "B", "before")).toEqual({ position: 1.5, renumber: [] });
    expect(planWorkspaceDrop(list, "A", "B", "after")).toEqual({ position: 2.5, renumber: [] });
  });

  test("first and last go one past the end", () => {
    const list = [w("A", 1), w("B", 2), w("C", 3)];
    expect(planWorkspaceDrop(list, "C", "A", "before")).toEqual({ position: 0, renumber: [] });
    expect(planWorkspaceDrop(list, "A", "C", "after")).toEqual({ position: 4, renumber: [] });
  });

  test("a drop that changes nothing, or onto itself, is null", () => {
    const list = [w("A", 1), w("B", 2), w("C", 3)];
    expect(planWorkspaceDrop(list, "B", "A", "after")).toBeNull();
    expect(planWorkspaceDrop(list, "B", "C", "before")).toBeNull();
    expect(planWorkspaceDrop(list, "B", "B", "before")).toBeNull();
    expect(planWorkspaceDrop(list, "gone", "B", "before")).toBeNull();
  });

  test("no room between tied neighbours renumbers the team's workspaces 1, 2, 3", () => {
    const list = [w("A", 1, 1), w("B", 1, 2), w("C", 1, 3)];
    expect(planWorkspaceDrop(list, "C", "B", "before")).toEqual({
      position: 2,
      renumber: [{ id: "B", position: 3 }],
    });
  });

  test("Move up and Move down pass the neighbour, and are null at the ends", () => {
    const list = [w("A", 1), w("B", 2), w("C", 3)];
    expect(planWorkspaceStep(list, "A", -1)).toBeNull();
    expect(planWorkspaceStep(list, "C", 1)).toBeNull();
    expect(planWorkspaceStep(list, "B", -1)).toEqual({ position: 0, renumber: [] });
    expect(planWorkspaceStep(list, "B", 1)).toEqual({ position: 4, renumber: [] });
    expect(planWorkspaceStep(list, "C", -1)).toEqual({ position: 1.5, renumber: [] });
  });

  test("applying a plan moves the workspace and the renumbered ones, in order", () => {
    const list = [w("A", 1, 1), w("B", 1, 2), w("C", 1, 3)];
    const plan = planWorkspaceDrop(list, "C", "B", "before")!;
    expect(applyWorkspacePlan(list, "C", plan).map((x) => [x.id, x.position])).toEqual([["A", 1], ["C", 2], ["B", 3]]);
  });
});
