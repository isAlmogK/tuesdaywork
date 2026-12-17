import { findBoard, listBoards, listWorkspaces } from "./lookups.ts";
import { TEAMS_LIST } from "./teams.ts";
import type { Execute } from "./types.ts";

const MAX_VALUES = 20;

function matching(names: string[], value: string): string[] {
  const needle = value.toLowerCase();
  return [...new Set(names)].filter((n) => n.toLowerCase().includes(needle)).slice(0, MAX_VALUES);
}

/** Completion never fails the client's request: on any error it offers nothing. */
function safe<A extends unknown[]>(fn: (...args: A) => Promise<string[]>) {
  return async (...args: A): Promise<string[]> => {
    try {
      return await fn(...args);
    } catch {
      return [];
    }
  };
}

/** Name completions for prompt arguments. `board` is a board name or id. */
export function createCompleters(execute: Execute) {
  return {
    board: safe(async (value: string) => matching((await listBoards(execute)).map((b) => b.name), value)),
    group: safe(async (value: string, board?: string) => matching((await findBoard(execute, board))?.groups.map((g) => g.name) ?? [], value)),
    column: safe(async (value: string, board?: string) => matching((await findBoard(execute, board))?.columns.map((c) => c.title) ?? [], value)),
    statusLabel: safe(async (value: string, board?: string) => {
      const columns = (await findBoard(execute, board))?.columns.filter((c) => c.type === "status") ?? [];
      const labels = columns.flatMap((c) => ((c.settings.labels as { name: string }[] | undefined) ?? []).map((l) => l.name));
      return matching(labels, value);
    }),
    person: safe(async (value: string) => {
      const { members } = (await execute("members.list", {})) as { members: { name: string }[] };
      return matching(members.map((m) => m.name), value);
    }),
    workspace: safe(async (value: string) => matching((await listWorkspaces(execute)).map((w) => w.name), value)),
    // Only routeExecute answers teams.list; elsewhere it fails and safe() offers nothing.
    team: safe(async (value: string) => matching(((await execute(TEAMS_LIST, {})) as { teams: { name: string }[] }).teams.map((t) => t.name), value)),
  };
}

export type Completers = ReturnType<typeof createCompleters>;
