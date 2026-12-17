"use server";

import type { ActionInput } from "@tuesday/core";
import type { Result } from "@/lib/result";
import { toFailure } from "@/lib/to-failure";
import { uiCall } from "@/server/ui-call";

type Settings = Record<string, unknown>;
type NewBoard = ActionInput<"boards.create">;

/** The settings with every source column id swapped for the copy's (a rollup's sourceColumnId, a formula's {id}). */
function remap(settings: Settings, ids: Map<string, string>): Settings {
  let json = JSON.stringify(settings);
  for (const [from, to] of ids) json = json.split(from).join(to);
  return JSON.parse(json) as Settings;
}

/**
 * Copies a board's groups, columns and their settings (not its items) as "<name> copy", in the same place, with the
 * same look and added views. Built from existing actions, so every step checks role and account like any other call.
 */
export async function duplicateBoard(boardId: string): Promise<Result<{ id: string; incomplete: boolean }>> {
  try {
    const source = await uiCall("boards.get", { boardId });
    if (!source.ok) return source;
    const board = source.data;
    const made = await uiCall("boards.create", {
      workspaceId: board.workspaceId, folderId: board.folderId ?? undefined, name: `${board.name} copy`.slice(0, 100),
      // The source's own icon and colour, read back as plain strings.
      description: board.description, icon: board.icon as NewBoard["icon"], color: board.color as NewBoard["color"],
    });
    if (!made.ok) return made;
    const copy = made.data;
    // Set when a step after the board exists fails: the copy is kept and the caller says it needs a look.
    let incomplete = false;
    const tried = (res: { ok: boolean }) => { if (!res.ok) incomplete = true; };

    // A new board comes with a default group and columns. Its groups go after the source's are in, so it always has one.
    for (const g of board.groups) {
      const res = await uiCall("groups.create", { boardId: copy.id, name: g.name, color: g.color });
      if (!res.ok) return res;
    }
    if (board.groups.length) for (const g of copy.groups) tried(await uiCall("groups.delete", { groupId: g.id }));
    for (const c of copy.columns) tried(await uiCall("columns.delete", { columnId: c.id }));

    // Subitem columns first: a rollup reads one. A column whose settings point at one that isn't there yet (a formula
    // reading a column to its right) is made plain, then gets its settings once every column exists.
    const ids = new Map<string, string>();
    const later: { id: string; settings: Settings }[] = [];
    const ordered = [...board.columns].sort((a, b) => (a.scope === b.scope ? a.position - b.position : a.scope === "subitem" ? -1 : 1));
    for (const c of ordered) {
      const base = { boardId: copy.id, scope: c.scope, type: c.type, title: c.title };
      let res = await uiCall("columns.create", { ...base, settings: remap(c.settings, ids) });
      if (!res.ok) {
        res = await uiCall("columns.create", base);
        if (res.ok) later.push({ id: res.data.id, settings: c.settings });
      }
      if (res.ok) ids.set(c.id, res.data.id);
      else incomplete = true;
    }
    for (const c of later) tried(await uiCall("columns.update", { columnId: c.id, settings: remap(c.settings, ids) }));
    if (board.views.length) tried(await uiCall("boards.update", { boardId: copy.id, views: board.views }));
    return { ok: true, data: { id: copy.id, incomplete } };
  } catch (err) {
    return toFailure(err);
  }
}
