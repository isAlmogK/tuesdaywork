import { beforeEach, expect, test, vi } from "vitest";
import { uiCall } from "@/server/ui-call";
import { duplicateBoard } from "./duplicate-board";

vi.mock("@/server/ui-call", () => ({ uiCall: vi.fn() }));

type Call = { name: string; input: Record<string, unknown> };
const col = (id: string, scope: "item" | "subitem", type: string, title: string, settings: Record<string, unknown> = {}, position = 1) =>
  ({ id, boardId: "src", scope, type, title, settings, position });

const SOURCE = {
  id: "src", workspaceId: "ws", name: "Launch", description: "Plans", icon: "rocket", color: "purple", createdAt: "2026-12-01T00:00:00.000Z",
  folderId: "f1", position: 1, views: ["kanban"],
  groups: [{ id: "g1", boardId: "src", name: "Now", color: "red", position: 1 }, { id: "g2", boardId: "src", name: "Later", color: "gray", position: 2 }],
  columns: [
    col("c-status", "item", "status", "Status", { labels: [{ id: "l1", name: "Done" }] }, 1),
    col("c-sum", "item", "rollup", "Hours", { sourceColumnId: "s-hours", function: "sum" }, 2),
    col("c-f", "item", "formula", "Double", { expression: "{c-later} * 2" }, 3),
    col("c-later", "item", "numbers", "Later", {}, 4),
    col("s-hours", "subitem", "numbers", "Hours", { unit: "h" }, 1),
  ],
};

let calls: Call[];
let made: string[];

beforeEach(() => {
  calls = [];
  made = [];
  let n = 0;
  vi.mocked(uiCall).mockReset().mockImplementation((async (name: string, input: Record<string, unknown>) => {
    calls.push({ name, input });
    switch (name) {
      case "boards.get": return { ok: true, data: SOURCE };
      case "boards.create": return {
        ok: true,
        data: { ...SOURCE, id: "copy", name: input.name, groups: [{ id: "tasks", name: "Tasks" }], columns: [{ id: "owner" }, { id: "due" }] },
      };
      case "columns.create": {
        // A formula pointing at a column that doesn't exist yet fails, like core's checkFormula.
        const settings = (input.settings ?? {}) as Record<string, unknown>;
        const expr = String(settings.expression ?? "");
        const ref = /\{([^}]+)\}/.exec(expr)?.[1];
        if (ref && !made.includes(ref)) return { ok: false, code: "invalid", message: `Formula: No column "${ref}" here.` };
        const id = `new-${++n}`;
        made.push(id);
        return { ok: true, data: { id } };
      }
      default: return { ok: true, data: {} };
    }
  }) as never);
});

const named = (name: string) => calls.filter((c) => c.name === name).map((c) => c.input);

test("makes '<name> copy' in the same workspace and folder, with the same look, and returns its id", async () => {
  expect(await duplicateBoard("src")).toEqual({ ok: true, data: { id: "copy", incomplete: false } });
  expect(named("boards.create")).toEqual([
    { workspaceId: "ws", folderId: "f1", name: "Launch copy", description: "Plans", icon: "rocket", color: "purple" },
  ]);
});

test("adds the source's groups in order, then removes the new board's default group", async () => {
  await duplicateBoard("src");
  expect(named("groups.create")).toEqual([
    { boardId: "copy", name: "Now", color: "red" },
    { boardId: "copy", name: "Later", color: "gray" },
  ]);
  expect(named("groups.delete")).toEqual([{ groupId: "tasks" }]);
  const order = calls.map((c) => c.name);
  expect(order.lastIndexOf("groups.create")).toBeLessThan(order.indexOf("groups.delete"));
});

test("replaces the default columns with the source's, subitem ones first, pointing at the copy's own columns", async () => {
  await duplicateBoard("src");
  expect(named("columns.delete")).toEqual([{ columnId: "owner" }, { columnId: "due" }]);
  const created = named("columns.create");
  expect(created.map((c) => c.title)).toEqual(["Hours", "Status", "Hours", "Double", "Double", "Later"]);
  expect(created[0]).toEqual({ boardId: "copy", scope: "subitem", type: "numbers", title: "Hours", settings: { unit: "h" } });
  // The rollup reads the copy's subitem column, not the source's.
  expect(created[2]).toMatchObject({ type: "rollup", settings: { sourceColumnId: "new-1", function: "sum" } });
});

test("a column that can't be made from its settings yet is made plain, then gets them once every column exists", async () => {
  await duplicateBoard("src");
  const created = named("columns.create");
  expect(created[3]).toMatchObject({ type: "formula", settings: { expression: "{c-later} * 2" } });
  expect(created[4]).toEqual({ boardId: "copy", scope: "item", type: "formula", title: "Double" });
  // new-4 is the plain formula; new-5 is Later.
  expect(named("columns.update")).toEqual([{ columnId: "new-4", settings: { expression: "{new-5} * 2" } }]);
});

test("keeps the source's added views", async () => {
  await duplicateBoard("src");
  expect(named("boards.update")).toEqual([{ boardId: "copy", views: ["kanban"] }]);
});

test("a board that can't be read returns that failure and makes nothing", async () => {
  vi.mocked(uiCall).mockImplementation((async (name: string) => {
    calls.push({ name, input: {} });
    return { ok: false, code: "not_found", message: "Board not found" };
  }) as never);
  expect(await duplicateBoard("src")).toEqual({ ok: false, code: "not_found", message: "Board not found" });
  expect(calls.map((c) => c.name)).toEqual(["boards.get"]);
});

test("a long name is cut to fit", async () => {
  vi.mocked(uiCall).mockImplementationOnce((async () => ({ ok: true, data: { ...SOURCE, name: "x".repeat(100) } })) as never);
  await duplicateBoard("src");
  expect(String(named("boards.create")[0]!.name)).toHaveLength(100);
});

test("never throws: an unexpected error comes back as a failure", async () => {
  vi.mocked(uiCall).mockImplementation(async () => { throw new Error("boom"); });
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await duplicateBoard("src")).toMatchObject({ ok: false, code: "unknown" });
});

test("a step that fails after the board exists keeps the copy and marks it incomplete", async () => {
  const usual = vi.mocked(uiCall).getMockImplementation()!;
  vi.mocked(uiCall).mockImplementation((async (name: string, input: Record<string, unknown>) =>
    name === "columns.delete" ? { ok: false, code: "conflict", message: "no" } : usual(name as never, input as never)) as never);
  expect(await duplicateBoard("src")).toEqual({ ok: true, data: { id: "copy", incomplete: true } });
});
