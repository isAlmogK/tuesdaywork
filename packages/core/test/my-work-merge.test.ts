import { describe, expect, it } from "vitest";
import { FOCUS_CAP, mergeInboxPages, mergeMyWork } from "../src/my-work-merge.ts";

const team = (id: string) => ({ id, name: id.toUpperCase() });
const item = (id: string, score: number, extra: Partial<{ bucket: string }> = {}) => ({
  id, name: id, boardId: `b-${id}`, boardName: "B", groupId: "g", parentId: null, parentName: null, values: {}, date: null as string | null, dateStart: null as string | null,
  statusColumnId: null, priorityColumnId: null, dateColumnId: null, priorityRank: null, done: false,
  snoozedUntil: null, score, reasons: [], bucket: "today" as const, ...extra,
});
const work = (ids: { id: string; score: number }[], over: Record<string, unknown> = {}) => ({
  userId: "u", today: "2026-11-27", timeZone: "UTC", items: ids.map((i) => item(i.id, i.score)),
  focus: ids.map((i) => ({ itemId: i.id, reason: `r-${i.id}` })), brief: null, source: "rules" as const, aiPending: false,
  plan: { itemIds: null, plannedAt: null, shutdownAt: null },
  buckets: [{ key: "today" as const, label: "Today", itemIds: ids.map((i) => i.id) }],
  upcoming: [{ day: "2026-11-27", itemIds: ids.map((i) => i.id) }], later: [], onHold: [] as string[],
  boards: ids.map((i) => ({ id: `b-${i.id}`, name: "B", columns: [] })), ...over,
});

describe("mergeMyWork", () => {
  it("returns one team's work unchanged apart from tags", () => {
    const w = work([{ id: "a", score: 1 }, { id: "b", score: 9 }]);
    const m = mergeMyWork([{ team: team("t1"), work: w }]);
    expect(m.focus.map((f) => f.itemId)).toEqual(["a", "b"]);
    expect(m.buckets[0]!.itemIds).toEqual(["a", "b"]);
    expect(m.items[0]).toMatchObject({ teamId: "t1", teamName: "T1" });
  });

  it("caps Focus at 7 across teams, highest score first", () => {
    const one = work(Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, score: i })));
    const two = work(Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, score: 10 + i })));
    const m = mergeMyWork([{ team: team("t1"), work: one }, { team: team("t2"), work: two }]);
    expect(m.focus).toHaveLength(FOCUS_CAP);
    expect(m.focus.slice(0, 5).map((f) => f.itemId)).toEqual(["b4", "b3", "b2", "b1", "b0"]);
    expect(m.focus[0]).toMatchObject({ teamId: "t2", reason: "r-b4" });
  });

  it("orders Focus across teams by tier before score: due today before a higher-scoring running item", () => {
    const one = work([{ id: "run", score: 55 }]);
    one.items[0] = { ...one.items[0]!, date: "2026-11-30", dateStart: "2026-11-26" };
    const two = work([{ id: "due", score: 35 }]);
    two.items[0] = { ...two.items[0]!, date: "2026-11-27" };
    const m = mergeMyWork([{ team: team("t1"), work: one }, { team: team("t2"), work: two }]);
    expect(m.focus.map((f) => f.itemId)).toEqual(["due", "run"]);
  });

  it("keeps every planned item, in each team's order, before the rest", () => {
    const planned = work([{ id: "p1", score: 0 }, { id: "p2", score: 5 }],
      { plan: { itemIds: ["p1", "p2"], plannedAt: "2026-11-27T08:00:00Z", shutdownAt: null } });
    const other = work(Array.from({ length: 7 }, (_, i) => ({ id: `o${i}`, score: 20 + i })));
    const m = mergeMyWork([{ team: team("t1"), work: other }, { team: team("t2"), work: planned }]);
    expect(m.focus.map((f) => f.itemId).slice(0, 2)).toEqual(["p1", "p2"]);
    expect(m.focus).toHaveLength(7);
    expect(m.plan.plannedAt).toBe("2026-11-27T08:00:00Z");
  });

  it("unions buckets, upcoming and boards, and lists briefs by team", () => {
    const m = mergeMyWork([
      { team: team("t1"), work: work([{ id: "a", score: 1 }], { brief: "Busy day" }) },
      { team: team("t2"), work: work([{ id: "b", score: 3 }]) },
    ]);
    expect(m.buckets[0]!.itemIds).toEqual(["b", "a"]);
    expect(m.upcoming[0]!.itemIds.sort()).toEqual(["a", "b"]);
    expect(m.boards.map((b) => b.teamId)).toEqual(["t1", "t2"]);
    expect(m.briefs).toEqual([{ teamId: "t1", teamName: "T1", brief: "Busy day" }]);
    expect(m.brief).toBeNull();
  });

  it("unions onHold across teams, highest score first; one team keeps its order", () => {
    const one = work([{ id: "a", score: 1 }, { id: "c", score: 5 }], { onHold: ["a", "c"] });
    const two = work([{ id: "b", score: 3 }], { onHold: ["b"] });
    expect(mergeMyWork([{ team: team("t1"), work: one }]).onHold).toEqual(["a", "c"]);
    expect(mergeMyWork([{ team: team("t1"), work: one }, { team: team("t2"), work: two }]).onHold).toEqual(["c", "b", "a"]);
  });

  it("is shut down only when every planned team is", () => {
    const a = work([{ id: "a", score: 1 }], { plan: { itemIds: ["a"], plannedAt: "2026-11-27T08:00:00Z", shutdownAt: "2026-11-27T17:00:00Z" } });
    const b = work([{ id: "b", score: 1 }], { plan: { itemIds: ["b"], plannedAt: "2026-11-27T09:00:00Z", shutdownAt: null } });
    expect(mergeMyWork([{ team: team("t1"), work: a }, { team: team("t2"), work: b }]).plan.shutdownAt).toBeNull();
  });
});

describe("mergeInboxPages", () => {
  const e = (id: string, at: string) => ({ id, cursor: `${at}_${id}` });
  it("merges newest first and keeps a cursor per team", () => {
    const r = mergeInboxPages([
      { team: team("t1"), entries: [e("1", "2026-11-27T10:00:00.000000Z"), e("2", "2026-11-27T08:00:00.000000Z")], nextCursor: null },
      { team: team("t2"), entries: [e("3", "2026-11-27T09:00:00.000000Z")], nextCursor: "2026-11-27T09:00:00.000000Z_3" },
    ], 2, {});
    expect(r.entries.map((x) => x.id)).toEqual(["1", "3"]);
    expect(r.cursors.t1).toEqual({ after: "2026-11-27T10:00:00.000000Z_1", more: true });
    expect(r.cursors.t2).toEqual({ after: "2026-11-27T09:00:00.000000Z_3", more: true });
    expect(r.more).toBe(true);
  });
  it("a team that showed nothing keeps its previous cursor", () => {
    const r = mergeInboxPages([
      { team: team("t1"), entries: [e("1", "2026-11-27T10:00:00.000000Z")], nextCursor: null },
      { team: team("t2"), entries: [e("3", "2026-11-26T09:00:00.000000Z")], nextCursor: null },
    ], 1, { t2: { after: "prev", more: true } });
    expect(r.cursors.t2).toEqual({ after: "prev", more: true });
    expect(r.cursors.t1).toEqual({ after: "2026-11-27T10:00:00.000000Z_1", more: false });
  });
});
