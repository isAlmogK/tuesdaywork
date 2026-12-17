"use client";

import { mergeMyWork, type TeamRef } from "@tuesday/core/my-work-merge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { doneLabelIds } from "@/columns/shared/done";
import { MY_WORK_HIDDEN_CHANGED } from "@/components/hide-from-my-work";
import { undoToast } from "@/lib/undo";
import { splitFailures } from "@/server/fan-out";
import { uiCallAll, uiCallAs } from "@/server/ui-call";
import { subitemInput } from "./add-subitem";
import { keepFocus } from "./focus";
import type { MyWork, MyWorkItem } from "./types";

export type SnoozePreset = "later_today" | "tomorrow" | "next_week";

/** From the click to the row leaving: the check and the status sweep show, then the row fades (150ms after 400ms). */
const DONE_LEAVE_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const without = (set: ReadonlySet<string>, id: string) => new Set([...set].filter((x) => x !== id));

export interface MyWorkApi {
  work: MyWork;
  /** Teams whose My Work didn't load; the rest still show. */
  failed: TeamRef[];
  /** Teams whose plan has ended (Tuesday Cloud): left out, with one quiet line each. */
  locked: TeamRef[];
  byId: Map<string, MyWorkItem>;
  refreshing: boolean;
  /** Reloads every team. Focus stays as it is (minus items now gone) unless refocus is set: the AI refresh, a
   *  confirmed plan and a shutdown pick a new Focus. */
  reload(opts?: { refocus?: boolean }): Promise<void>;
  updateValue(itemId: string, columnId: string, value: unknown): Promise<void>;
  /** Sets the status to Done at once (the cell sweeps), then the row fades and leaves once the save went through. */
  markDone(itemId: string): Promise<void>;
  /** Items marked done whose rows are on their way out. */
  leaving: ReadonlySet<string>;
  /** Items marked done in this session (Undo takes one back), for "Today is clear.". */
  doneToday: number;
  snooze(itemId: string, preset: SnoozePreset): Promise<void>;
  /** Adds a subitem under a My Work item, assigned to me when its board's subitems have a People column. */
  addSubitem(parentId: string, name: string): Promise<void>;
  acceptPlan(itemIds: string[]): Promise<boolean>;
}

export function useMyWork(initial: MyWork, initialFailed: TeamRef[] = [], initialLocked: TeamRef[] = []): MyWorkApi {
  const [work, setWork] = useState(initial);
  const [failed, setFailed] = useState(initialFailed);
  const [locked, setLocked] = useState(initialLocked);
  const [refreshing, setRefreshing] = useState(false);
  const byId = useMemo(() => new Map(work.items.map((i) => [i.id, i])), [work.items]);
  // Every write goes to the item's own team.
  const teamOf = useCallback((itemId: string) => byId.get(itemId)?.teamId ?? "", [byId]);
  const asked = useRef(false);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  // A ref too, so a second click on a row already leaving does nothing.
  const leavingRef = useRef(new Set<string>());
  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(() => new Set());

  const reload = useCallback(async ({ refocus = false }: { refocus?: boolean } = {}) => {
    const parts = await uiCallAll("myWork.get", {});
    const ok = parts.flatMap((p) => (p.result.ok ? [{ team: p.team, work: p.result.data }] : []));
    if (ok.length) {
      const next = mergeMyWork(ok);
      setWork((prev) => {
        if (refocus) return next;
        const held = new Set(next.onHold);
        const live = new Set(next.items.filter((i) => !i.snoozedUntil && !held.has(i.id)).map((i) => i.id));
        return { ...next, focus: keepFocus(prev.focus, next.focus, live) };
      });
    }
    const split = splitFailures(parts);
    setFailed(split.failed);
    setLocked(split.locked);
  }, []);

  // Hiding or showing a board (sidebar or board menu) changes which items belong here.
  useEffect(() => {
    const onChange = () => void reload();
    window.addEventListener(MY_WORK_HIDDEN_CHANGED, onChange);
    return () => window.removeEventListener(MY_WORK_HIDDEN_CHANGED, onChange);
  }, [reload]);

  // The page renders with rules; for each team whose AI hasn't run today, ask once, then reload them all.
  useEffect(() => {
    const pending = initial.parts.filter((p) => p.work.aiPending);
    if (!pending.length || asked.current) return;
    asked.current = true;
    setRefreshing(true);
    void Promise.all(pending.map((p) => uiCallAs(p.team.id, "myWork.refresh", {})))
      .then(() => reload({ refocus: true }))
      .finally(() => setRefreshing(false));
  }, [initial.parts, reload]);

  // Sends a change, toasts a failure, then reloads either way. Returns whether the change succeeded.
  const run = useCallback(async (p: Promise<{ ok: boolean; message?: string }>) => {
    const res = await p;
    if (!res.ok) toast.error(res.message ?? "That didn't work");
    await reload();
    return res.ok;
  }, [reload]);

  const updateValue = useCallback(async (itemId: string, columnId: string, value: unknown) => {
    setWork((w) => ({ ...w, items: w.items.map((i) => (i.id === itemId ? { ...i, values: { ...i.values, [columnId]: value } } : i)) }));
    await run(uiCallAs(teamOf(itemId), "items.update", { itemId, values: { [columnId]: value } }));
  }, [run, teamOf]);

  const markDone = useCallback(async (itemId: string) => {
    const item = byId.get(itemId);
    const col = work.boards.find((b) => b.id === item?.boardId)?.columns.find((c) => c.id === item?.statusColumnId);
    const done = col ? [...doneLabelIds(col)][0] : undefined;
    if (!item || !col || !done) return void toast.error("This item's board has no Done status");
    if (leavingRef.current.has(itemId)) return;
    // Undo puts the status back as it was (null clears it), and the reload brings the row back.
    const previous = item.values[col.id] ?? null;
    const setStatus = (value: unknown) => setWork((w) => ({
      ...w, items: w.items.map((i) => (i.id === itemId ? { ...i, values: { ...i.values, [col.id]: value } } : i)),
    }));
    const settle = (on: boolean) => {
      if (on) leavingRef.current.add(itemId);
      else leavingRef.current.delete(itemId);
      setLeaving((s) => (on ? new Set(s).add(itemId) : without(s, itemId)));
    };
    // The row stays a moment: its status sweeps to Done and its check draws, then it fades (my-work-row.tsx).
    const left = wait(DONE_LEAVE_MS);
    setStatus(done);
    settle(true);
    const res = await uiCallAs(item.teamId, "items.update", { itemId, values: { [col.id]: done } });
    if (!res.ok) {
      // Never left half-faded: the row comes back with its old status.
      settle(false);
      setStatus(previous);
      toast.error(res.message ?? "That didn't work");
      await reload();
      return;
    }
    await left;
    setWork((w) => ({ ...w, items: w.items.filter((i) => i.id !== itemId), focus: w.focus.filter((f) => f.itemId !== itemId) }));
    settle(false);
    setDoneIds((s) => new Set(s).add(itemId));
    // run shows its own error; false tells undoToast and ⌘Z the undo failed.
    undoToast(`Done: ${item.name}`, async () => {
      const ok = await run(uiCallAs(item.teamId, "items.update", { itemId, values: { [col.id]: previous } }));
      if (ok) setDoneIds((s) => without(s, itemId));
      return ok;
    }, "success");
    await reload();
  }, [byId, work.boards, run, reload]);

  const snooze = useCallback(async (itemId: string, preset: SnoozePreset) => {
    await run(uiCallAs(teamOf(itemId), "myWork.snooze", { itemId, preset }));
  }, [run, teamOf]);
  const addSubitem = useCallback(async (parentId: string, name: string) => {
    const parent = byId.get(parentId);
    if (!parent) return;
    const columns = work.boards.find((b) => b.id === parent.boardId)?.columns ?? [];
    const { input, assigned } = subitemInput(parent, columns, work.userId, name);
    if ((await run(uiCallAs(parent.teamId, "items.create", input))) && !assigned) {
      toast(`Added to ${parent.boardName}. Its subitems have no People column, so it isn't in your My Work.`);
    }
  }, [byId, work.boards, work.userId, run]);
  // Each team gets its own part of the plan, in the order picked.
  const acceptPlan = useCallback(async (itemIds: string[]) => {
    const byTeam = new Map<string, string[]>();
    for (const id of itemIds) byTeam.set(teamOf(id), [...(byTeam.get(teamOf(id)) ?? []), id]);
    const results = await Promise.all([...byTeam].map(async ([teamId, ids]) =>
      ({ teamId, res: await uiCallAs(teamId, "myWork.acceptPlan", { itemIds: ids }) })));
    for (const { teamId, res } of results) {
      if (!res.ok) toast.error(`Couldn't save the plan for ${work.teams.find((t) => t.id === teamId)?.name ?? "a team"}.`);
    }
    await reload({ refocus: true });
    return results.every((r) => r.res.ok);
  }, [teamOf, work.teams, reload]);

  return { work, failed, locked, byId, refreshing, reload, updateValue, markDone, leaving, doneToday: doneIds.size, snooze, addSubitem, acceptPlan };
}
