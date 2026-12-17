"use server";

import type { ActionInput, ActionOutput } from "@tuesday/core";
import { currentCaller } from "@/lib/session";
import type { Result } from "@/lib/result";
import { toFailure } from "@/lib/to-failure";
import { samplePlan, todayIn } from "@/my-work/sample-plan";
import { uiCall } from "@/server/ui-call";

type Board = ActionOutput<"boards.create">;
type Column = Board["columns"][number];
type Values = NonNullable<ActionInput<"items.create">["values"]>;

const SIGNED_OUT = { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." } as const;
const ALREADY_STARTED = { ok: false, code: "conflict", message: "This team already has a workspace. Open it from the sidebar." } as const;

/**
 * These functions start a team's first workspace. The screen that calls them is only shown to a team with none, but
 * it can be open in two tabs, or a teammate can get there first: with a workspace already there, they make nothing.
 */
async function noWorkspaceYet(): Promise<Result<true>> {
  const list = await uiCall("workspaces.list", {});
  if (!list.ok) return list;
  return list.data.workspaces.length > 0 ? ALREADY_STARTED : { ok: true, data: true };
}

/** The board's first item column of a type (a new board has one each of Owner, Status, Due date and Priority). */
const itemColumn = (board: Board, type: string): Column | undefined => board.columns.find((c) => c.scope === "item" && c.type === type);

/** A label's id by its name, read from the column's own settings; undefined when there is no such label. */
function labelId(column: Column | undefined, name: string | null): string | undefined {
  if (!column || !name) return undefined;
  const labels = (column.settings as { labels?: unknown }).labels;
  return Array.isArray(labels) ? (labels as { id?: unknown; name?: unknown }[]).find((l) => l.name === name && typeof l.id === "string")?.id as string | undefined : undefined;
}

/**
 * A first team's sample: the "Getting started" workspace with a small "Product launch (sample)" board, its three groups
 * and eight items assigned to the caller, dated around today in their time zone (as My Work counts days). Built from
 * actions, so every step checks role and account. The first failure comes back as is; whatever was made before it
 * stays (the workspace, and the board with some of its groups and items).
 */
export async function createSampleBoard(): Promise<Result<{ boardId: string }>> {
  try {
    const caller = await currentCaller();
    if (!caller) return SIGNED_OUT;
    // The person's time zone in this team (My Work saves the browser's on the first visit); UTC when unknown.
    const prefs = await uiCall("prefs.get", {});
    const plan = samplePlan(todayIn(new Date(), prefs.ok ? prefs.data.timeZone : null));

    const free = await noWorkspaceYet();
    if (!free.ok) return free;
    const ws = await uiCall("workspaces.create", { name: "Getting started" });
    if (!ws.ok) return ws;
    const made = await uiCall("boards.create", { workspaceId: ws.data.id, name: "Product launch (sample)", icon: "rocket" });
    if (!made.ok) return made;
    const board = made.data;

    // A new board comes with one group (Tasks): it becomes the plan's first, and the others go after it.
    const groupIds = new Map<string, string>();
    const [first, ...rest] = plan.groups;
    const tasks = board.groups[0];
    if (first && tasks) {
      const res = await uiCall("groups.update", { groupId: tasks.id, name: first.name, color: first.color });
      if (!res.ok) return res;
      groupIds.set(first.name, tasks.id);
    }
    for (const g of tasks ? rest : plan.groups) {
      const res = await uiCall("groups.create", { boardId: board.id, name: g.name, color: g.color });
      if (!res.ok) return res;
      groupIds.set(g.name, res.data.id);
    }

    const owner = itemColumn(board, "people");
    const status = itemColumn(board, "status");
    const due = itemColumn(board, "date");
    const priority = itemColumn(board, "priority");
    for (const item of plan.items) {
      // A label the board doesn't have is left out, so the item is made without it rather than failing.
      const statusId = labelId(status, item.status);
      const priorityId = labelId(priority, item.priority);
      const values: Values = {
        ...(owner ? { [owner.id]: [caller.actor.userId] } : {}),
        ...(statusId && status ? { [status.id]: statusId } : {}),
        ...(due ? { [due.id]: { date: item.due } } : {}),
        ...(priorityId && priority ? { [priority.id]: priorityId } : {}),
      };
      const res = await uiCall("items.create", { boardId: board.id, groupId: groupIds.get(item.group), name: item.name, values });
      if (!res.ok) return res;
    }
    return { ok: true, data: { boardId: board.id } };
  } catch (err) {
    return toFailure(err);
  }
}

/** "Start with an empty board": a workspace named "My workspace" with "My first board" in it (core's default group and
 *  columns). A failing board leaves the workspace. */
export async function createFirstBoard(): Promise<Result<{ boardId: string }>> {
  try {
    const free = await noWorkspaceYet();
    if (!free.ok) return free;
    const ws = await uiCall("workspaces.create", { name: "My workspace" });
    if (!ws.ok) return ws;
    const made = await uiCall("boards.create", { workspaceId: ws.data.id, name: "My first board" });
    if (!made.ok) return made;
    return { ok: true, data: { boardId: made.data.id } };
  } catch (err) {
    return toFailure(err);
  }
}
