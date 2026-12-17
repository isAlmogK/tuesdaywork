import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { currentCaller } from "@/lib/session";
import { uiCall } from "@/server/ui-call";
import { createFirstBoard, createSampleBoard } from "./sample-board";

vi.mock("@/server/ui-call", () => ({ uiCall: vi.fn() }));
vi.mock("@/lib/session", () => ({ currentCaller: vi.fn() }));

type Call = { name: string; input: Record<string, unknown> };
const labels = (...names: string[]) => ({ labels: names.map((n) => ({ id: `l-${n}`, name: n, color: "blue" })) });
const col = (id: string, type: string, title: string, settings: Record<string, unknown> = {}, scope = "item") =>
  ({ id, boardId: "b1", scope, type, title, settings, position: 1 });

// What boards.create returns for a new board: a Tasks group and the default columns (subitems have their own).
const BOARD = {
  id: "b1", workspaceId: "ws1", name: "Product launch (sample)", groups: [{ id: "tasks", boardId: "b1", name: "Tasks", color: "blue", position: 1 }],
  columns: [
    col("s-owner", "people", "Owner", {}, "subitem"),
    col("s-status", "status", "Status", labels("In Progress", "Done", "Stuck"), "subitem"),
    col("owner", "people", "Owner"),
    col("status", "status", "Status", labels("In Progress", "Done", "Stuck")),
    col("due", "date", "Due date"),
    col("prio", "priority", "Priority", labels("Critical", "High", "Medium", "Low")),
  ],
};

let calls: Call[];
let board: typeof BOARD;

beforeEach(() => {
  calls = [];
  board = BOARD;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
  vi.mocked(currentCaller).mockResolvedValue({ accountId: "acc", actor: { userId: "u1", role: "admin", via: "ui" } } as never);
  let n = 0;
  vi.mocked(uiCall).mockReset().mockImplementation((async (name: string, input: Record<string, unknown>) => {
    calls.push({ name, input });
    switch (name) {
      case "workspaces.list": return { ok: true, data: { workspaces: [] } };
      case "prefs.get": return { ok: true, data: { timeZone: "Europe/London" } };
      case "workspaces.create": return { ok: true, data: { id: "ws1", name: input.name } };
      case "boards.create": return { ok: true, data: { ...board, name: input.name } };
      case "groups.create": return { ok: true, data: { id: `g-${input.name}`, name: input.name } };
      case "items.create": return { ok: true, data: { id: `i-${++n}` } };
      default: return { ok: true, data: {} };
    }
  }) as never);
});

afterEach(() => vi.useRealTimers());

const named = (name: string) => calls.filter((c) => c.name === name).map((c) => c.input);

test("makes the workspace, the board, its groups, then its items, in that order, and returns the board id", async () => {
  expect(await createSampleBoard()).toEqual({ ok: true, data: { boardId: "b1" } });
  const order = calls.map((c) => c.name);
  expect(order).toEqual(["prefs.get", "workspaces.list", "workspaces.create", "boards.create", "groups.update", "groups.create", "groups.create", ...Array(8).fill("items.create")]);
  expect(named("workspaces.create")).toEqual([{ name: "Getting started" }]);
  expect(named("boards.create")).toEqual([{ workspaceId: "ws1", name: "Product launch (sample)", icon: "rocket" }]);
  // The new board's Tasks group becomes the first group; the others are added after it.
  expect(named("groups.update")).toEqual([{ groupId: "tasks", name: "This week", color: "blue" }]);
  expect(named("groups.create")).toEqual([{ boardId: "b1", name: "Next up", color: "purple" }, { boardId: "b1", name: "Done", color: "gray" }]);
});

test("each item goes in its group, assigned to the caller, with label ids read from the new board and a date from today", async () => {
  await createSampleBoard();
  const items = named("items.create");
  expect(items[0]).toEqual({
    boardId: "b1", groupId: "tasks", name: "Write the launch announcement",
    values: { owner: ["u1"], status: "l-In Progress", due: { date: "2026-12-02" }, prio: "l-High" },
  });
  // No status: the key is left out rather than sent empty.
  expect(items[2]).toEqual({
    boardId: "b1", groupId: "tasks", name: "Book the demo recording",
    values: { owner: ["u1"], due: { date: "2026-12-04" }, prio: "l-Medium" },
  });
  expect(items.filter((i) => i.groupId === "g-Next up").map((i) => i.name)).toEqual(["Draft the pricing page", "Plan the first webinar", "Collect three customer quotes"]);
  expect(items.filter((i) => i.groupId === "g-Done").every((i) => (i.values as Record<string, unknown>).status === "l-Done")).toBe(true);
});

test("today is the day in the person's time zone", async () => {
  vi.setSystemTime(new Date("2026-12-02T23:30:00Z"));
  vi.mocked(uiCall).mockImplementationOnce((async () => ({ ok: true, data: { timeZone: "Asia/Tokyo" } })) as never);
  await createSampleBoard();
  expect((named("items.create")[0]!.values as Record<string, unknown>).due).toEqual({ date: "2026-12-03" });
});

test("labels the board doesn't have (renamed in a later core) are left out, and the items are still made", async () => {
  board = { ...BOARD, columns: BOARD.columns.map((c) => (c.id === "status" ? { ...c, settings: labels("Doing", "Finished") } : c)) };
  expect(await createSampleBoard()).toEqual({ ok: true, data: { boardId: "b1" } });
  const items = named("items.create");
  expect(items).toHaveLength(8);
  for (const i of items) expect(i.values).not.toHaveProperty("status");
  expect(items[0]!.values).toHaveProperty("prio", "l-High");
});

test("a failing boards.create returns that failure and makes no groups or items", async () => {
  const usual = vi.mocked(uiCall).getMockImplementation()!;
  vi.mocked(uiCall).mockImplementation((async (name: string, input: Record<string, unknown>) =>
    name === "boards.create" ? (calls.push({ name, input }), { ok: false, code: "forbidden", message: "Not allowed" }) : usual(name as never, input as never)) as never);
  expect(await createSampleBoard()).toEqual({ ok: false, code: "forbidden", message: "Not allowed" });
  expect(calls.map((c) => c.name)).toEqual(["prefs.get", "workspaces.list", "workspaces.create", "boards.create"]);
});

test("the first failing item stops the rest and is returned as is", async () => {
  const usual = vi.mocked(uiCall).getMockImplementation()!;
  vi.mocked(uiCall).mockImplementation((async (name: string, input: Record<string, unknown>) =>
    name === "items.create" && input.name === "Fix the sign-up bug" ? { ok: false, code: "invalid", message: "Bad value" } : usual(name as never, input as never)) as never);
  expect(await createSampleBoard()).toEqual({ ok: false, code: "invalid", message: "Bad value" });
  expect(named("items.create")).toHaveLength(1);
});

test("a failed time zone read falls back to UTC rather than stopping", async () => {
  vi.mocked(uiCall).mockImplementationOnce((async () => ({ ok: false, code: "unknown", message: "no" })) as never);
  expect(await createSampleBoard()).toEqual({ ok: true, data: { boardId: "b1" } });
  expect((named("items.create")[0]!.values as Record<string, unknown>).due).toEqual({ date: "2026-12-02" });
});

test("no session: says so and makes nothing", async () => {
  vi.mocked(currentCaller).mockResolvedValue(null);
  expect(await createSampleBoard()).toMatchObject({ ok: false, code: "unauthorized" });
  expect(calls).toEqual([]);
});

test("never throws: an unexpected error comes back as a failure", async () => {
  vi.mocked(uiCall).mockImplementation(async () => { throw new Error("boom"); });
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await createSampleBoard()).toMatchObject({ ok: false, code: "unknown" });
  expect(await createFirstBoard()).toMatchObject({ ok: false, code: "unknown" });
});

test("createFirstBoard makes 'My workspace' and 'My first board' and returns the board id", async () => {
  expect(await createFirstBoard()).toEqual({ ok: true, data: { boardId: "b1" } });
  expect(calls.map((c) => c.name)).toEqual(["workspaces.list", "workspaces.create", "boards.create"]);
  expect(named("workspaces.create")).toEqual([{ name: "My workspace" }]);
  expect(named("boards.create")).toEqual([{ workspaceId: "ws1", name: "My first board" }]);
});

test("createFirstBoard returns a failing workspaces.create as is and makes no board", async () => {
  vi.mocked(uiCall).mockImplementation((async (name: string, input: Record<string, unknown>) => {
    calls.push({ name, input });
    if (name === "workspaces.list") return { ok: true, data: { workspaces: [] } };
    return { ok: false, code: "forbidden", message: "Not allowed" };
  }) as never);
  expect(await createFirstBoard()).toEqual({ ok: false, code: "forbidden", message: "Not allowed" });
  expect(calls.map((c) => c.name)).toEqual(["workspaces.list", "workspaces.create"]);
});


test("a team that already has a workspace gets a conflict and nothing is made (a second tab, a teammate)", async () => {
  const usual = vi.mocked(uiCall).getMockImplementation()!;
  vi.mocked(uiCall).mockImplementation((async (name: string, input: Record<string, unknown>) =>
    name === "workspaces.list" ? { ok: true, data: { workspaces: [{ id: "ws0" }] } } : usual(name as never, input as never)) as never);
  expect(await createSampleBoard()).toMatchObject({ ok: false, code: "conflict" });
  expect(await createFirstBoard()).toMatchObject({ ok: false, code: "conflict" });
  expect(named("workspaces.create")).toEqual([]);
});
