import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { GoogleEvent } from "../src/calendar/types.ts";
import { setAiEarliestHour } from "../src/actions/my-work.ts";
import { myWorkDays } from "../src/db/schema/my-work.ts";
import { fakeGoogle } from "./fake-google.ts";
import { addMember, createTestAccount, db, fakeAi } from "./helpers.ts";

beforeAll(() => setAiEarliestHour(0));
beforeEach(() => fakeGoogle.reset());
afterEach(() => vi.useRealTimers());

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (days: number) => iso(new Date(Date.now() + days * 86_400_000));

const topPriority = (prio: { settings: Record<string, unknown> }) => (prio.settings as { labels: { id: string }[] }).labels[0]!.id;

async function setup() {
  const a = await createTestAccount();
  await a.call("prefs.update", { timeZone: "UTC" });
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (type: string) => board.columns.find((c) => c.type === type && c.scope === "item")!;
  const [owner, status, due, prio] = [col("people"), col("status"), col("date"), col("priority")];
  const doneId = (status.settings as { doneLabelId: string }).doneLabelId;
  const highId = (prio.settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === "High")!.id;
  const mine = (name: string, values: Record<string, unknown> = {}) =>
    a.call("items.create", { boardId: board.id, name, values: { [owner.id]: [a.userId], ...values } });
  return { a, board, owner, status, due, prio, doneId, highId, mine };
}

test("My Work lists my open items across boards with buckets and reasons", async () => {
  const { a, due, prio, status, doneId, highId, mine, board, owner } = await setup();
  const late = await mine("Late report", { [due.id]: { date: shift(-3) } });
  const today = await mine("Ship it", { [due.id]: { date: shift(0) }, [prio.id]: highId });
  await mine("Finished", { [status.id]: doneId });
  await a.call("items.create", { boardId: board.id, name: "Someone else's" });
  const parent = await mine("Parent");
  await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Child", values: {} });
  const sub = board.columns.find((c) => c.type === "people" && c.scope === "subitem");
  if (sub) await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "My child", values: { [sub.id]: [a.userId] } });

  const work = await a.call("myWork.get", {});
  const names = work.items.map((i) => i.name);
  expect(names).toEqual(expect.arrayContaining(["Late report", "Ship it", "Parent"]));
  expect(names).not.toContain("Finished");
  expect(names).not.toContain("Someone else's");
  if (sub) expect(work.items.find((i) => i.name === "My child")).toMatchObject({ parentName: "Parent", boardName: "Launch" });
  expect(work.buckets.find((b) => b.key === "overdue")!.itemIds).toEqual([late.id]);
  expect(work.buckets.find((b) => b.key === "today")!.itemIds).toEqual([today.id]);
  // Overdue items have their own section above Focus, so Focus holds the rest.
  expect(work.focus.map((f) => f.itemId)).not.toContain(late.id);
  expect(work.focus[0]).toEqual({ itemId: today.id, reason: "Due today · High priority" });
  expect(work.upcoming[0]).toEqual({ day: shift(0), itemIds: [today.id] });
  expect(work.source).toBe("rules");
  expect(work.aiPending).toBe(false);
  expect(work.boards[0]!.columns.map((c) => c.id)).toContain(owner.id);
});

test("a Timeline dates an item when its Date is empty, and the row shows the column the date came from", async () => {
  const { a, board, due, mine } = await setup();
  const timeline = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  const running = await mine("Running", { [timeline.id]: { from: shift(-5), to: shift(-2) } });
  const both = await mine("Both", { [timeline.id]: { from: shift(-5), to: shift(-2) }, [due.id]: { date: shift(0) } });
  const undated = await mine("Undated");

  const work = await a.call("myWork.get", {});
  const byId = (id: string) => work.items.find((i) => i.id === id)!;
  expect(byId(running.id)).toMatchObject({ date: shift(-2), bucket: "overdue", dateColumnId: timeline.id });
  expect(byId(both.id)).toMatchObject({ date: shift(0), bucket: "today", dateColumnId: due.id });
  expect(byId(undated.id)).toMatchObject({ date: null, bucket: "no_date", dateColumnId: due.id });
});

test("a Status column titled Priority is the row's priority", async () => {
  const { a, board, prio, mine } = await setup();
  await a.call("columns.delete", { columnId: prio.id });
  const priorityCol = await a.call("columns.create", {
    boardId: board.id, type: "status", title: "Priority",
    settings: { labels: [{ id: "crit", name: "Critical", color: "green" }, { id: "high", name: "High", color: "indigo" }] },
  });
  const item = await mine("Ranked", { [priorityCol.id]: "high" });

  const work = await a.call("myWork.get", {});
  const row = work.items.find((i) => i.id === item.id)!;
  expect(row.priorityColumnId).toBe(priorityCol.id);
  expect(row.priorityRank).toBe(2);
  expect(row.reasons).toContain("High priority");
});

test("snooze changes Focus", async () => {
  const { a, due, mine } = await setup();
  const quiet = await mine("Quiet one", { [due.id]: { date: shift(0) } });
  const loud = await mine("Loud one");
  let work = await a.call("myWork.get", {});
  expect(work.focus[0]!.itemId).toBe(quiet.id);
  expect(work.items[0]).not.toHaveProperty("pinned");
  await a.call("myWork.snooze", { itemId: quiet.id, preset: "tomorrow" });
  work = await a.call("myWork.get", {});
  expect(work.focus.map((f) => f.itemId)).not.toContain(quiet.id);
  expect(work.items.find((i) => i.id === quiet.id)!.snoozedUntil).not.toBeNull();
  await a.call("myWork.snooze", { itemId: quiet.id, until: null });
  expect((await a.call("myWork.get", {})).items.find((i) => i.id === quiet.id)!.snoozedUntil).toBeNull();
  expect(loud.id).toBeTruthy();
});

test("an AI day's Focus keeps the AI's order and reasons", async () => {
  const { a, due, mine } = await setup();
  const today = { [due.id]: { date: shift(0) } };
  const first = await mine("Alpha", today);
  const second = await mine("A much longer name, created later", today);
  const third = await mine("Gamma", today);
  // Neither alphabetical nor by id: the larger id first, then the smaller, then the middle one.
  const [lo, mid, hi] = [first.id, second.id, third.id].sort();
  const reasons = [
    { itemId: hi!, reason: "AI: most urgent" },
    { itemId: lo!, reason: "AI: next" },
    { itemId: mid!, reason: "AI: then this" },
  ];
  await db.insert(myWorkDays).values({ accountId: a.accountId, userId: a.userId, day: shift(0), source: "ai", reasons, aiRanAt: new Date() });
  const work = await a.call("myWork.get", {});
  expect(work.source).toBe("ai");
  expect(work.aiPending).toBe(false);
  expect(work.focus).toEqual(reasons);
});

test("people columns that don't count are left out", async () => {
  const { a, owner, mine } = await setup();
  await mine("Counted");
  await a.call("columns.update", { columnId: owner.id, settings: { countsForMyWork: false } });
  expect((await a.call("myWork.get", {})).items).toHaveLength(0);
});

test("with an AI key but no AI run today, aiPending is true", async () => {
  const { a, mine } = await setup();
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  await mine("Anything");
  expect((await a.call("myWork.get", {})).aiPending).toBe(true);
});

test("cross-user and cross-account: snooze only works on items you can see", async () => {
  const { a, mine } = await setup();
  const item = await mine("Mine");
  const mate = await addMember(a.accountId);
  expect((await mate.call("myWork.get", {})).items).toHaveLength(0);
  const b = await createTestAccount();
  await expect(b.call("myWork.snooze", { itemId: item.id, preset: "tomorrow" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("myWork.acceptPlan", { itemIds: [item.id] })).rejects.toMatchObject({ code: "invalid" });
  expect(await b.call("myWork.shutdown", {})).toEqual({ done: [], unfinished: [], movedTo: null });
});

test("refresh asks the AI once a day and keeps only ids it was given", async () => {
  const { a, mine, due } = await setup();
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  const one = await mine("One", { [due.id]: { date: shift(0) } });
  const two = await mine("Two", { [due.id]: { date: shift(0) } });
  // Not a Focus candidate (due tomorrow): never offered to the AI.
  await mine("Tomorrow's", { [due.id]: { date: shift(1) } });
  fakeAi.queue.push({ focus: [{ itemId: two.id, reason: "Unblocks the launch" }, { itemId: "made-up", reason: "x" }, { itemId: one.id, reason: "Due today" }, { itemId: two.id, reason: "Repeated" }], brief: "Two things today.\nStart with Two." });
  const work = await a.call("myWork.refresh", {});
  expect(work.source).toBe("ai");
  expect(work.focus).toEqual([{ itemId: two.id, reason: "Unblocks the launch" }, { itemId: one.id, reason: "Due today" }]);
  expect(work.brief).toBe("Two things today.\nStart with Two.");
  expect(work.aiPending).toBe(false);
  expect(fakeAi.prompts[0]).toContain("One");
  expect(fakeAi.prompts[0]).not.toContain("Tomorrow's");
  await a.call("myWork.refresh", {}); // second call today: no AI call
  expect(fakeAi.prompts).toHaveLength(1);
});

test("refresh falls back to rules when the AI fails, and does not retry today", async () => {
  const { a, mine } = await setup();
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  await mine("One");
  fakeAi.fail = true;
  const work = await a.call("myWork.refresh", {});
  expect(work.source).toBe("rules");
  expect(work.aiPending).toBe(false);
});

test("plan my day: suggest, accept, then Focus follows the plan; shutdown carries unfinished items to tomorrow", async () => {
  const { a, mine, status, doneId } = await setup();
  const one = await mine("One");
  const two = await mine("Two");
  const suggestion = await a.call("myWork.planDay", {});
  expect(suggestion.source).toBe("rules");
  const accepted = await a.call("myWork.acceptPlan", { itemIds: [two.id, one.id] });
  expect(accepted.focus.map((f) => f.itemId)).toEqual([two.id, one.id]);
  expect(accepted.plan.plannedAt).not.toBeNull();
  await a.call("items.update", { itemId: two.id, values: { [status.id]: doneId } });
  const preview = await a.call("myWork.shutdown", {});
  expect(preview).toEqual({ done: [{ id: two.id, name: "Two" }], unfinished: [{ id: one.id, name: "One" }], movedTo: null });
  const result = await a.call("myWork.shutdown", { confirm: true });
  expect(result.movedTo).toBe(shift(1));
  const dayRow = async (day: string) => (await db.select().from(myWorkDays)
    .where(and(eq(myWorkDays.accountId, a.accountId), eq(myWorkDays.userId, a.userId), eq(myWorkDays.day, day))))[0];
  expect((await dayRow(shift(1)))?.plan).toEqual([one.id]);
  expect((await dayRow(shift(0)))?.shutdownAt).not.toBeNull();
  await a.call("myWork.shutdown", { confirm: true }); // again: tomorrow's plan is not duplicated
  expect((await dayRow(shift(1)))?.plan).toEqual([one.id]);
  await expect(a.call("myWork.acceptPlan", { itemIds: ["00000000-0000-0000-0000-000000000000"] })).rejects.toMatchObject({ code: "invalid" });
});

test("shutdown with no plan lists my items marked done today, with names, and Focus as unfinished", async () => {
  const { a, board, mine, status, due, doneId } = await setup();
  const open = await mine("Still open", { [due.id]: { date: shift(0) } });
  const wrapped = await mine("Wrapped up");
  const theirs = await a.call("items.create", { boardId: board.id, name: "Not mine" });
  await a.call("items.update", { itemId: wrapped.id, values: { [status.id]: doneId } });
  await a.call("items.update", { itemId: theirs.id, values: { [status.id]: doneId } });
  const preview = await a.call("myWork.shutdown", {});
  expect(preview).toEqual({ done: [{ id: wrapped.id, name: "Wrapped up" }], unfinished: [{ id: open.id, name: "Still open" }], movedTo: null });
  const result = await a.call("myWork.shutdown", { confirm: true });
  expect(result.movedTo).toBe(shift(1));
  const [tomorrow] = await db.select().from(myWorkDays)
    .where(and(eq(myWorkDays.accountId, a.accountId), eq(myWorkDays.userId, a.userId), eq(myWorkDays.day, shift(1))));
  expect(tomorrow?.plan).toEqual([open.id]);
});

test("quick add without AI uses the default board and assigns me", async () => {
  const { a, board, owner } = await setup();
  await expect(a.call("myWork.quickAdd", { text: "Call Dana" })).rejects.toMatchObject({ code: "invalid" });
  await a.call("prefs.update", { defaultBoardId: board.id });
  const res = await a.call("myWork.quickAdd", { text: "Call Dana" });
  expect(res.source).toBe("rules");
  expect(res.assigned).toBe(true);
  expect(res.item).toMatchObject({ name: "Call Dana", boardId: board.id, values: { [owner.id]: [a.userId] } });
});

test("quick add on a board with no People column creates the item unassigned", async () => {
  const { a, board, owner } = await setup();
  await a.call("columns.delete", { columnId: owner.id });
  await a.call("prefs.update", { defaultBoardId: board.id });
  const res = await a.call("myWork.quickAdd", { text: "Water plants" });
  expect(res.assigned).toBe(false);
  expect(res.item).toMatchObject({ name: "Water plants", values: {} });
  expect((await a.call("myWork.quickAdd", { text: "Peek", preview: true })).assigned).toBe(false);
});

test("quick add with AI parses board, date, priority and people from real choices only", async () => {
  const { a, board, due, prio, highId, owner } = await setup();
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana about pricing", date: shift(2), priority: highId, personIds: [a.userId, "stranger"] });
  const preview = await a.call("myWork.quickAdd", { text: "call dana about pricing friday, high", preview: true });
  expect(preview.item).toBeNull();
  expect(preview.parsed).toMatchObject({ boardId: board.id, boardName: "Launch", name: "Call Dana about pricing", date: shift(2), priorityLabelId: highId, personIds: [a.userId] });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana about pricing", date: shift(2), priority: highId, personIds: [] });
  const created = await a.call("myWork.quickAdd", { text: "call dana about pricing friday, high" });
  expect(created.item!.values).toMatchObject({ [due.id]: { date: shift(2) }, [prio.id]: highId, [owner.id]: [a.userId] });
});

test("quick add drops an impossible AI date and rejects blank text", async () => {
  const { a, board, due } = await setup();
  await a.call("prefs.update", { defaultBoardId: board.id });
  await expect(a.call("myWork.quickAdd", { text: "   " })).rejects.toMatchObject({ code: "invalid" });
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Pay rent", date: "2026-02-31", priority: null, personIds: [] });
  const res = await a.call("myWork.quickAdd", { text: "pay rent feb 31" });
  expect(res.parsed.date).toBeNull();
  expect(res.item).toMatchObject({ name: "Pay rent", boardId: board.id });
  expect(res.item!.values[due.id]).toBeUndefined();
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "  ", date: null, priority: null, personIds: [] });
  const blank = await a.call("myWork.quickAdd", { text: "  Water plants " });
  expect(blank.item!.name).toBe("Water plants");
});

test("quick add falls back to the default board when the AI fails", async () => {
  const { a, board, owner } = await setup();
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  await a.call("prefs.update", { defaultBoardId: board.id });
  fakeAi.fail = true;
  const res = await a.call("myWork.quickAdd", { text: "Call Dana" });
  expect(res.source).toBe("rules");
  expect(res.item).toMatchObject({ name: "Call Dana", boardId: board.id, values: { [owner.id]: [a.userId] } });
});

test("quick add with boardId and no AI creates on that board and makes it the default", async () => {
  const { a, board } = await setup();
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Errands" });
  const peek = await a.call("myWork.quickAdd", { text: "Buy milk", boardId: other.id, preview: true });
  expect(peek.parsed).toMatchObject({ boardId: other.id, boardName: "Errands" });
  expect((await a.call("prefs.get", {})).defaultBoardId).toBeNull();
  const res = await a.call("myWork.quickAdd", { text: "Buy milk", boardId: other.id });
  expect(res.source).toBe("rules");
  expect(res.item).toMatchObject({ name: "Buy milk", boardId: other.id });
  expect((await a.call("prefs.get", {})).defaultBoardId).toBe(other.id);
});

test("quick add with boardId and AI keeps the AI's date and priority but forces the board", async () => {
  const { a, board, due, prio, highId } = await setup();
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Errands" });
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: shift(2), priority: highId, personIds: [] });
  const res = await a.call("myWork.quickAdd", { text: "call dana friday, high", boardId: board.id });
  expect(fakeAi.prompts[0]).not.toContain(other.id);
  expect(res.source).toBe("ai");
  expect(res.item).toMatchObject({ name: "Call Dana", boardId: board.id });
  expect(res.item!.values).toMatchObject({ [due.id]: { date: shift(2) }, [prio.id]: highId });
  fakeAi.queue.push({ boardId: other.id, groupId: null, name: "Wrong board", date: null, priority: null, personIds: [] });
  const wrong = await a.call("myWork.quickAdd", { text: "Pay rent", boardId: board.id });
  expect(wrong.source).toBe("rules");
  expect(wrong.item).toMatchObject({ name: "Pay rent", boardId: board.id });
  fakeAi.fail = true;
  const failed = await a.call("myWork.quickAdd", { text: "Water plants", boardId: board.id });
  expect(failed.item).toMatchObject({ name: "Water plants", boardId: board.id });
});

test("quick add with another account's or a deleted board is not_found", async () => {
  const { a, board } = await setup();
  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
  const gone = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Gone" });
  await a.call("boards.delete", { boardId: gone.id });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: gone.id })).rejects.toMatchObject({ code: "not_found" });
});

async function withHoldLabel(a: Awaited<ReturnType<typeof setup>>["a"], status: Awaited<ReturnType<typeof setup>>["status"]) {
  const labels = (status.settings as { labels: { id: string; name: string; color: string }[] }).labels;
  await a.call("columns.update", { columnId: status.id, settings: { labels: [...labels, { id: "l-hold", name: "On hold", color: "gray" }] } });
  return "l-hold";
}

test("on-hold items leave Focus and the date sections and are listed in onHold by date then name", async () => {
  const { a, status, due, prio, mine } = await setup();
  const hold = await withHoldLabel(a, status);
  const open = await mine("Open", { [due.id]: { date: shift(0) } });
  const zed = await mine("Zed waits", { [status.id]: hold, [due.id]: { date: shift(0) } });
  const amy = await mine("Amy waits", { [status.id]: hold, [due.id]: { date: shift(0) } });
  const early = await mine("Early hold", { [status.id]: hold, [due.id]: { date: shift(-2) } });
  const far = await mine("Far hold", { [status.id]: hold, [due.id]: { date: shift(40) } });
  const undated = await mine("No date hold", { [status.id]: hold });
  await a.call("items.update", { itemId: zed.id, values: { [prio.id]: topPriority(prio) } });
  const work = await a.call("myWork.get", {});
  const held = [early.id, amy.id, zed.id, far.id, undated.id];
  expect(work.onHold).toEqual(held);
  expect(work.items.map((i) => i.id)).toEqual(expect.arrayContaining([open.id, ...held]));
  const shown = [...work.focus.map((f) => f.itemId), ...work.buckets.flatMap((b) => b.itemIds), ...work.upcoming.flatMap((d) => d.itemIds), ...work.later];
  for (const id of held) expect(shown).not.toContain(id);
  expect(work.focus.map((f) => f.itemId)).toEqual([open.id]);
  expect(work.buckets.find((b) => b.key === "today")!.itemIds).toEqual([open.id]);
  // holdLabelIds: [] means no status counts as on hold.
  await a.call("columns.update", { columnId: status.id, settings: { holdLabelIds: [] } });
  expect((await a.call("myWork.get", {})).onHold).toEqual([]);
});

test("plan my day and shutdown ignore on-hold items", async () => {
  const { a, status, due, mine } = await setup();
  const hold = await withHoldLabel(a, status);
  const one = await mine("One", { [due.id]: { date: shift(0) } });
  await mine("Held", { [status.id]: hold, [due.id]: { date: shift(-1) } });
  expect((await a.call("myWork.planDay", {})).itemIds).toEqual([one.id]);
  // Put on hold after it was planned: it leaves Focus and isn't carried to tomorrow.
  const two = await mine("Two");
  await a.call("myWork.acceptPlan", { itemIds: [one.id, two.id] });
  await a.call("items.update", { itemId: two.id, values: { [status.id]: hold } });
  expect((await a.call("myWork.get", {})).focus.map((f) => f.itemId)).toEqual([one.id]);
  expect(await a.call("myWork.shutdown", {})).toEqual({ done: [], unfinished: [{ id: one.id, name: "One" }], movedTo: null });
});

test("refresh doesn't offer on-hold items to the AI", async () => {
  const { a, status, due, mine } = await setup();
  const hold = await withHoldLabel(a, status);
  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  const one = await mine("Visible one", { [due.id]: { date: shift(0) } });
  const held = await mine("Parked one", { [status.id]: hold });
  fakeAi.queue.push({ focus: [{ itemId: held.id, reason: "x" }, { itemId: one.id, reason: "Go" }], brief: "One thing." });
  const work = await a.call("myWork.refresh", {});
  expect(fakeAi.prompts[0]).not.toContain("Parked one");
  expect(work.focus).toEqual([{ itemId: one.id, reason: "Go" }]);
});

test("overdue items stay out of Focus, the AI's candidates and plan my day, but an accepted plan keeps them", async () => {
  const { a, due, prio, mine } = await setup();
  fakeAi.reset();
  const late = await mine("Late one", { [due.id]: { date: shift(-2) } });
  const now = await mine("Now one", { [due.id]: { date: shift(0) } });
  await a.call("items.update", { itemId: late.id, values: { [prio.id]: topPriority(prio) } });
  let work = await a.call("myWork.get", {});
  expect(work.buckets.find((b) => b.key === "overdue")!.itemIds).toEqual([late.id]);
  expect(work.focus.map((f) => f.itemId)).toEqual([now.id]);
  expect((await a.call("myWork.planDay", {})).itemIds).toEqual([now.id]);

  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ focus: [{ itemId: late.id, reason: "x" }, { itemId: now.id, reason: "Go" }], brief: "One thing." });
  work = await a.call("myWork.refresh", {});
  expect(fakeAi.prompts[0]).not.toContain("Late one");
  expect(work.focus).toEqual([{ itemId: now.id, reason: "Go" }]);

  // The plan is the user's choice: a planned overdue item stays in Focus.
  work = await a.call("myWork.acceptPlan", { itemIds: [late.id, now.id] });
  expect(work.focus.map((f) => f.itemId)).toEqual([late.id, now.id]);
});

test("quick add: assignMe: false leaves me out even where the Owner column fills in the creator", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  await a.call("columns.update", { columnId: owner.id, settings: { defaultToCreator: true } });
  const out = await a.call("myWork.quickAdd", { text: "Water plants", boardId: board.id, assignMe: false });
  expect(out.item!.values[owner.id]).toBeUndefined();
});

test("quick add: date wins over the parsed date and must be a real day; assignMe: false leaves me out but keeps people from the text", async () => {
  const { a, board, due, owner } = await setup();
  await a.call("prefs.update", { defaultBoardId: board.id });
  const dated = await a.call("myWork.quickAdd", { text: "Call Dana", date: "2026-12-03" });
  expect(dated.parsed.date).toBe("2026-12-03");
  expect(dated.item!.values).toMatchObject({ [due.id]: { date: "2026-12-03" }, [owner.id]: [a.userId] });
  await expect(a.call("myWork.quickAdd", { text: "Pay rent", date: "2026-02-30" })).rejects.toMatchObject({ code: "invalid" });
  const unassigned = await a.call("myWork.quickAdd", { text: "Water plants", assignMe: false });
  expect(unassigned.assigned).toBe(false);
  expect(unassigned.item!.values[owner.id]).toBeUndefined();
  expect((await a.call("myWork.quickAdd", { text: "Peek", assignMe: false, preview: true })).assigned).toBe(false);

  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: shift(2), priority: null, personIds: [] });
  const ai = await a.call("myWork.quickAdd", { text: "call dana friday", date: shift(5) });
  expect(ai.source).toBe("ai");
  expect(ai.parsed.date).toBe(shift(5));
  expect(ai.item!.values).toMatchObject({ [due.id]: { date: shift(5) } });
  // assignMe: false leaves only me out: Dana, picked from the text, is still assigned.
  const dana = await addMember(a.accountId);
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: null, priority: null, personIds: [dana.userId] });
  const aiUnassigned = await a.call("myWork.quickAdd", { text: "ask dana to call", assignMe: false });
  expect(aiUnassigned.assigned).toBe(false);
  expect(aiUnassigned.item!.values[owner.id]).toEqual([dana.userId]);

  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: theirs.id, date: shift(1), assignMe: false })).rejects.toMatchObject({ code: "not_found" });
});

test("quick add: groupId puts the item in that group and wins over the AI's group; groupId and values need boardId", async () => {
  const { a, board } = await setup();
  const first = board.groups[0]!;
  const later = await a.call("groups.create", { boardId: board.id, name: "Later" });
  const plain = await a.call("myWork.quickAdd", { text: "Default group", boardId: board.id });
  expect(plain.item!.groupId).toBe(first.id);
  const peek = await a.call("myWork.quickAdd", { text: "Peek", boardId: board.id, groupId: later.id, preview: true });
  expect(peek.parsed.groupId).toBe(later.id);
  const res = await a.call("myWork.quickAdd", { text: "Plan offsite", boardId: board.id, groupId: later.id });
  expect(res.item).toMatchObject({ groupId: later.id, boardId: board.id });

  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: first.id, name: "Call Dana", date: null, priority: null, personIds: [] });
  const ai = await a.call("myWork.quickAdd", { text: "call dana", boardId: board.id, groupId: later.id });
  expect(ai.source).toBe("ai");
  expect(ai.item!.groupId).toBe(later.id);

  await expect(a.call("myWork.quickAdd", { text: "No board", groupId: later.id })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("myWork.quickAdd", { text: "No board", values: {} })).rejects.toMatchObject({ code: "invalid" });
});

test("quick add: another board's group and another account's group are not_found", async () => {
  const { a, board } = await setup();
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Errands" });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: board.id, groupId: other.groups[0]!.id })).rejects.toMatchObject({ code: "not_found" });
  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: board.id, groupId: theirs.groups[0]!.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("myWork.quickAdd", { text: "Peek", boardId: board.id, groupId: theirs.groups[0]!.id, preview: true })).rejects.toMatchObject({ code: "not_found" });
});

test("quick add: values are set and win over the parsed date, priority and people, and over date", async () => {
  const { a, board, due, prio, status, owner, highId } = await setup();
  const lowId = (prio.settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === "Low")!.id;
  const workingId = (status.settings as { labels: { id: string; name: string }[] }).labels[0]!.id;
  const notes = await a.call("columns.create", { boardId: board.id, type: "text", title: "Notes" });
  const res = await a.call("myWork.quickAdd", {
    text: "Write brief", boardId: board.id, date: "2026-12-01",
    values: { [status.id]: workingId, [notes.id]: "From the dialog", [due.id]: { date: "2026-12-09" } },
  });
  expect(res.parsed.date).toBe("2026-12-09");
  expect(res.item!.values).toMatchObject({ [status.id]: workingId, [notes.id]: "From the dialog", [due.id]: { date: "2026-12-09" }, [owner.id]: [a.userId] });

  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  const dana = await addMember(a.accountId);
  const lee = await addMember(a.accountId);
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: shift(2), priority: highId, personIds: [dana.userId] });
  const ai = await a.call("myWork.quickAdd", {
    text: "call dana friday, high", boardId: board.id,
    values: { [due.id]: { date: shift(4) }, [prio.id]: lowId, [owner.id]: [lee.userId] },
  });
  expect(ai.source).toBe("ai");
  expect(ai.parsed).toMatchObject({ date: shift(4), priorityLabelId: lowId, personIds: [lee.userId] });
  expect(ai.assigned).toBe(true);
  // People picked in the dialog are added to Assign to me; Dana, from the text, loses to the explicit pick.
  expect(ai.item!.values).toMatchObject({ [due.id]: { date: shift(4) }, [prio.id]: lowId, [owner.id]: [a.userId, lee.userId] });
});

test("quick add: People values unite with Assign to me; a one-person column keeps the pick", async () => {
  const { a, board, owner } = await setup();
  const dana = await addMember(a.accountId);
  const both = await a.call("myWork.quickAdd", { text: "Pair up", boardId: board.id, values: { [owner.id]: [dana.userId, a.userId] } });
  expect(both.item!.values[owner.id]).toEqual([a.userId, dana.userId]);
  const notMe = await a.call("myWork.quickAdd", { text: "Hand off", boardId: board.id, assignMe: false, values: { [owner.id]: [dana.userId] } });
  expect(notMe.assigned).toBe(false);
  expect(notMe.item!.values[owner.id]).toEqual([dana.userId]);
  const cleared = await a.call("myWork.quickAdd", { text: "Just me", boardId: board.id, values: { [owner.id]: [] } });
  expect(cleared.item!.values[owner.id]).toEqual([a.userId]);

  await a.call("columns.update", { columnId: owner.id, settings: { multiple: false } });
  const single = await a.call("myWork.quickAdd", { text: "Dana's", boardId: board.id, values: { [owner.id]: [dana.userId] } });
  expect(single.assigned).toBe(false);
  expect(single.item!.values[owner.id]).toEqual([dana.userId]);
  const mine = await a.call("myWork.quickAdd", { text: "Mine", boardId: board.id });
  expect(mine.item!.values[owner.id]).toEqual([a.userId]);
});

test("quick add: bad values are invalid, another account's column is not_found, and preview checks them", async () => {
  const { a, board, prio, owner } = await setup();
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Errands" });
  const otherPrio = other.columns.find((c) => c.type === "priority")!;
  const files = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  const sub = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "text", title: "Sub note" });
  const bad = (values: Record<string, unknown>, preview = false) => a.call("myWork.quickAdd", { text: "Peek", boardId: board.id, values, preview });
  await expect(bad({ [otherPrio.id]: (otherPrio.settings as { labels: { id: string }[] }).labels[0]!.id })).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ [sub.id]: "x" })).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ "not-an-id": "x" })).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ [prio.id]: "no-such-label" })).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ [prio.id]: "no-such-label" }, true)).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ [files.id]: [] })).rejects.toMatchObject({ code: "invalid" });
  await expect(bad({ [owner.id]: ["stranger"] })).rejects.toMatchObject({ code: "invalid" });

  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  const theirPrio = theirs.columns.find((c) => c.type === "priority")!;
  await expect(bad({ [theirPrio.id]: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(bad({ [theirPrio.id]: "x" }, true)).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.list", { boardId: board.id })).items).toHaveLength(0);
});

test("plan my day counts today's Google meetings and suggests fewer items", async () => {
  // Fix the clock (Date only) at noon UTC so 3h30m of meetings can't cross midnight.
  vi.useFakeTimers({ toFake: ["Date"] });
  const noon = new Date(`${iso(new Date())}T12:00:00Z`);
  vi.setSystemTime(noon);
  const { a, mine, due } = await setup();
  for (let i = 0; i < 7; i++) await mine(`Task ${i}`, { [due.id]: { date: shift(0) } });
  const before = await a.call("myWork.planDay", {});
  expect(before.meetingMinutes).toBe(0);
  expect(before.itemIds).toHaveLength(7);
  const at = (h: number, m = 0) => new Date(noon.getTime() + (h * 60 + m) * 60_000).toISOString();
  const ev = (id: string, start: string, end: string): GoogleEvent => ({ id, cancelled: false, declined: false, fromTuesday: false, title: id, link: `https://g/${id}`, allDay: false, start, end });
  await a.via("ui").call("calendar.connect", { code: "c", codeVerifier: "v", redirectUri: "https://t/cb" });
  fakeGoogle.events.set("primary@x", [ev("m1", at(1), at(3)), ev("m2", at(4), at(5, 30))]);
  const plan = await a.call("myWork.planDay", {});
  expect(plan.meetingMinutes).toBe(210);
  expect(plan.itemIds.length).toBe(Math.max(3, 7 - Math.floor(210 / 60)));
  expect(plan.itemIds.length).toBeLessThan(before.itemIds.length);
  fakeGoogle.fail = true;
  expect((await a.call("myWork.planDay", {})).meetingMinutes).toBe(0);
});

test("hideBoard leaves a board's items out of my My Work and plan my day; show brings them back; teammates are not affected", async () => {
  const { a, board, due, mine } = await setup();
  const mate = await addMember(a.accountId);
  const other = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Side project" });
  const otherOwner = other.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const otherDue = other.columns.find((c) => c.type === "date" && c.scope === "item")!;
  const kept = await mine("Kept", { [due.id]: { date: shift(0) } });
  const hidden = await a.call("items.create", {
    boardId: other.id, name: "Hidden", values: { [otherOwner.id]: [a.userId, mate.userId], [otherDue.id]: { date: shift(0) } },
  });

  const result = await a.call("myWork.hideBoard", { boardId: other.id, hidden: true });
  expect(result).toEqual({ boardId: other.id, hidden: true });
  await a.call("myWork.hideBoard", { boardId: other.id, hidden: true }); // twice keeps one id
  expect((await a.call("prefs.get", {})).hiddenBoardIds).toEqual([other.id]);

  const work = await a.call("myWork.get", {});
  expect(work.items.map((i) => i.id)).toEqual([kept.id]);
  expect(work.focus.map((f) => f.itemId)).not.toContain(hidden.id);
  expect(work.buckets.find((b) => b.key === "today")!.itemIds).toEqual([kept.id]);
  expect(work.upcoming[0]!.itemIds).toEqual([kept.id]);
  expect(work.boards.map((b) => b.id)).toEqual([board.id]);
  expect((await a.call("myWork.planDay", {})).itemIds).not.toContain(hidden.id);
  // An accepted plan can't hold it either.
  await expect(a.call("myWork.acceptPlan", { itemIds: [hidden.id] })).rejects.toMatchObject({ code: "invalid" });

  // The teammate still sees it.
  expect((await mate.call("myWork.get", {})).items.map((i) => i.id)).toContain(hidden.id);
  expect((await mate.call("prefs.get", {})).hiddenBoardIds).toEqual([]);

  await a.call("myWork.hideBoard", { boardId: other.id, hidden: false });
  expect((await a.call("prefs.get", {})).hiddenBoardIds).toEqual([]);
  expect((await a.call("myWork.get", {})).items.map((i) => i.id)).toEqual(expect.arrayContaining([kept.id, hidden.id]));
  // prefs.update keeps the hidden list.
  await a.call("myWork.hideBoard", { boardId: other.id, hidden: true });
  expect((await a.call("prefs.update", { timeZone: "Europe/London" })).hiddenBoardIds).toEqual([other.id]);
});

test("cross-account: hideBoard with another account's or a missing board is not_found", async () => {
  const { a } = await setup();
  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const theirs = await b.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(a.call("myWork.hideBoard", { boardId: theirs.id, hidden: true })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("myWork.hideBoard", { boardId: "00000000-0000-4000-8000-000000000000", hidden: true })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("prefs.get", {})).hiddenBoardIds).toEqual([]);
});

test("a board's ranked date columns decide My Work's date: an empty Start Date no longer hides the End Date", async () => {
  const { a, board, due, mine } = await setup();
  const end = await a.call("columns.create", { boardId: board.id, type: "date", title: "End Date" });
  const item = await mine("Ship pricing page", { [end.id]: { date: shift(0) } });

  // Without ranks, My Work reads the first Date column (Due date), which is empty.
  let work = await a.call("myWork.get", {});
  expect(work.items.find((i) => i.id === item.id)).toMatchObject({ date: null, bucket: "no_date", dateColumnId: due.id });

  await a.call("columns.update", { columnId: end.id, settings: { myWorkDateRank: 1 } });
  work = await a.call("myWork.get", {});
  expect(work.items.find((i) => i.id === item.id)).toMatchObject({ date: shift(0), bucket: "today", dateColumnId: end.id });
});

test("quick add puts the date in the first column My Work reads; a Timeline gets a one-day range", async () => {
  const { a, board, due } = await setup();
  const tl = await a.call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  await a.call("columns.update", { columnId: tl.id, settings: { myWorkDateRank: 1 } });
  const res = await a.call("myWork.quickAdd", { text: "Review leads", boardId: board.id, date: shift(0) });
  expect(res.item!.values[tl.id]).toEqual({ from: shift(0), to: shift(0) });
  expect(res.item!.values[due.id]).toBeUndefined();
  const work = await a.call("myWork.get", {});
  expect(work.items.find((i) => i.id === res.item!.id)).toMatchObject({ bucket: "today" });
});

test("quick add: defaultDate applies when the words name no date; a date in the words wins; date wins over both", async () => {
  const { a, board, due } = await setup();
  // Without AI, the words are never parsed for a date, so defaultDate applies.
  const plain = await a.call("myWork.quickAdd", { text: "Water plants", boardId: board.id, defaultDate: shift(4) });
  expect(plain.item!.values[due.id]).toEqual({ date: shift(4) });

  fakeAi.reset();
  await a.via("ui").call("settings.setAiKey", { key: "sk-ant-good" });
  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: shift(2), priority: null, personIds: [] });
  const worded = await a.call("myWork.quickAdd", { text: "call dana friday", boardId: board.id, defaultDate: shift(0) });
  expect(worded.item!.values[due.id]).toEqual({ date: shift(2) });

  fakeAi.queue.push({ boardId: board.id, groupId: null, name: "Call Dana", date: shift(2), priority: null, personIds: [] });
  const picked = await a.call("myWork.quickAdd", { text: "call dana friday", boardId: board.id, date: shift(5), defaultDate: shift(0) });
  expect(picked.item!.values[due.id]).toEqual({ date: shift(5) });
});

test("Focus is today's work: undated and later items stay out, whatever their priority", async () => {
  const { a, due, prio, highId, mine } = await setup();
  const undated = await mine("Undated but High", { [prio.id]: highId });
  const tomorrow = await mine("Due tomorrow", { [due.id]: { date: shift(1) }, [prio.id]: highId });
  const today = await mine("Due today", { [due.id]: { date: shift(0) } });
  const work = await a.call("myWork.get", {});
  expect(work.focus.map((f) => f.itemId)).toEqual([today.id]);
  expect(work.buckets.find((b) => b.key === "no_date")!.itemIds).toContain(undated.id);
  expect(work.buckets.find((b) => b.key === "this_week")!.itemIds.concat(work.buckets.find((b) => b.key === "next_week")!.itemIds)).toContain(tomorrow.id);
  // A stored AI pick that isn't a Focus candidate is dropped.
  await db.insert(myWorkDays).values({
    accountId: a.accountId, userId: a.userId, day: shift(0), source: "ai", aiRanAt: new Date(),
    reasons: [{ itemId: undated.id, reason: "x" }, { itemId: today.id, reason: "Go" }],
  });
  expect((await a.call("myWork.get", {})).focus).toEqual([{ itemId: today.id, reason: "Go" }]);
});

test("a running subitem is in Focus; its parent reads the subitems' span rollup and gives way to it", async () => {
  const { a, board, mine } = await setup();
  const subOwner = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "people", title: "Owner" });
  const subTimeline = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "timeline", title: "Timeline" });
  const span = await a.call("columns.create", { boardId: board.id, type: "rollup", title: "Timeline", settings: { sourceColumnId: subTimeline.id, function: "span" } });
  const parent = await mine("Achievements");
  const running = await a.call("items.create", {
    boardId: board.id, parentId: parent.id, name: "Yearly achievements",
    values: { [subOwner.id]: [a.userId], [subTimeline.id]: { from: shift(-1), to: shift(3) } },
  });
  await a.call("items.create", { boardId: board.id, parentId: parent.id, name: "Someone else's part", values: { [subTimeline.id]: { from: shift(-2), to: shift(5) } } });

  let work = await a.call("myWork.get", {});
  const byId = (id: string) => work.items.find((i) => i.id === id)!;
  expect(byId(running.id)).toMatchObject({ date: shift(3), dateStart: shift(-1), score: 30 });
  expect(byId(running.id).reasons[0]).toMatch(/^In progress, ends /);
  // The rollup spans all the subitems, not only mine.
  expect(byId(parent.id)).toMatchObject({ date: shift(5), dateStart: shift(-2), dateColumnId: span.id });
  expect(work.focus.map((f) => f.itemId)).toEqual([running.id]);

  // With its subitem snoozed, the parent is in Focus on its own rollup.
  await a.call("myWork.snooze", { itemId: running.id, preset: "tomorrow" });
  work = await a.call("myWork.get", {});
  expect(work.focus.map((f) => f.itemId)).toEqual([parent.id]);
});
