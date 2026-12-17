import type { ActionOutput } from "@tuesday/core";
import { mergeMyWork } from "@tuesday/core/my-work-merge";
import { expect, it } from "vitest";
import { ALL_TEAMS, filterWork, loadTeamFilter, saveTeamFilter } from "./team-filter";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

it("defaults to all teams and remembers a team per user", () => {
  const s = mem();
  expect(loadTeamFilter(s, "u1", ["t1", "t2"])).toBe(ALL_TEAMS);
  saveTeamFilter(s, "u1", "t2");
  expect(loadTeamFilter(s, "u1", ["t1", "t2"])).toBe("t2");
  expect(loadTeamFilter(s, "u2", ["t1", "t2"])).toBe(ALL_TEAMS);
});
it("falls back to all teams when the saved team is gone", () => {
  const s = mem();
  saveTeamFilter(s, "u1", "t9");
  expect(loadTeamFilter(s, "u1", ["t1", "t2"])).toBe(ALL_TEAMS);
});

type Raw = ActionOutput<"myWork.get">;
const raw = (id: string, boardId: string, brief: string): Raw => ({
  userId: "u", today: "2026-11-16", timeZone: "UTC", source: "rules", aiPending: false, brief,
  plan: { itemIds: null, plannedAt: null, shutdownAt: null },
  items: [{
    id, name: id, boardId, boardName: boardId, groupId: "g", parentId: null, parentName: null, values: {}, date: null,
    statusColumnId: null, priorityColumnId: null, dateStart: null, dateColumnId: null, priorityRank: null, done: false,
    snoozedUntil: null, score: 0, reasons: [], bucket: "today",
  }],
  focus: [{ itemId: id, reason: "Due today" }],
  buckets: [{ key: "today", label: "Today", itemIds: [id] }],
  upcoming: [{ day: "2026-11-16", itemIds: [id] }],
  later: [], onHold: [],
  boards: [{ id: boardId, name: boardId, columns: [] }],
});

it("filterWork keeps one team's items, focus, sections, boards, briefs and part", () => {
  const work = mergeMyWork([{ team: { id: "t1", name: "Harbor" }, work: raw("a", "b1", "One") }, { team: { id: "t2", name: "Cedar Dev" }, work: raw("b", "b2", "Two") }]);
  expect(filterWork(work, ALL_TEAMS)).toBe(work);
  const only = filterWork(work, "t2");
  expect(only.items.map((i) => i.id)).toEqual(["b"]);
  expect(only.focus.map((f) => f.itemId)).toEqual(["b"]);
  expect(only.buckets[0]!.itemIds).toEqual(["b"]);
  expect(only.upcoming[0]!.itemIds).toEqual(["b"]);
  expect(filterWork(mergeMyWork([{ team: { id: "t1", name: "Harbor" }, work: { ...raw("a", "b1", "One"), onHold: ["a"] } }, { team: { id: "t2", name: "Cedar Dev" }, work: raw("b", "b2", "Two") }]), "t2").onHold).toEqual([]);
  expect(only.boards.map((b) => b.id)).toEqual(["b2"]);
  expect(only.briefs.map((b) => b.brief)).toEqual(["Two"]);
  expect(only.parts.map((p) => p.team.id)).toEqual(["t2"]);
  expect(only.teams).toHaveLength(2); // the filter still lists every team
});

it("filterWork takes one team's own plan, so Plan my day / Shut down follows the filter", () => {
  const planned = { ...raw("a", "b1", "One"), plan: { itemIds: ["a"], plannedAt: "2026-11-16T08:00:00.000Z", shutdownAt: null } };
  const work = mergeMyWork([{ team: { id: "t1", name: "Harbor" }, work: planned }, { team: { id: "t2", name: "Cedar Dev" }, work: { ...raw("b", "b2", "Two"), timeZone: "Asia/Jerusalem" } }]);
  expect(work.plan.plannedAt).not.toBeNull();
  expect(filterWork(work, "t1").plan).toEqual(planned.plan);
  expect(filterWork(work, "t2").plan).toEqual({ itemIds: null, plannedAt: null, shutdownAt: null });
  expect(filterWork(work, "t2").timeZone).toBe("Asia/Jerusalem");
  expect(filterWork({ ...work, parts: work.parts.filter((p) => p.team.id === "t1") }, "t2").plan.plannedAt).toBeNull();
});
