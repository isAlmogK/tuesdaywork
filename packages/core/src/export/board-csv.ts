import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { boardDetail } from "../actions/boards.ts";
import { callerToday } from "../actions/board-summaries.ts";
import { type GoalProgress, boardProgress } from "../actions/goals.ts";
import { listMembers } from "../actions/members.ts";
import { type CItem, type Computed, computedText, formulaValue, rollupValue } from "../computed/index.ts";
import { docs, files } from "../db/schema/docs.ts";
import { groups, items } from "../db/schema/work.ts";
import { doneLabelIds, statusColumnOf } from "../my-work/assignment.ts";
import type { ActionContext } from "../runtime/types.ts";
import { csvText } from "./csv.ts";

type BoardColumn = Awaited<ReturnType<typeof boardDetail>>["columns"][number];
type Row = CItem & { groupId: string; parentId: string | null; name: string };

/** What a cell needs beyond its own item: names for the ids it holds, and the numbers worked out for the board. */
interface Lookups {
  emails: Map<string, string>;
  fileNames: Map<string, string>;
  docTitles: Map<string, string>;
  goals: Map<string, GoalProgress>;
  itemColumns: BoardColumn[];
  subitemColumns: BoardColumn[];
  subitemsOf(itemId: string): Row[];
  today: string;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const named = (options: unknown, ids: string[]) => {
  const all = Array.isArray(options) ? (options as { id: string; name: string }[]) : [];
  return ids.flatMap((id) => all.find((o) => o.id === id)?.name ?? []);
};
/** The names of the ids that still exist, separated by commas. */
const through = (ids: unknown, names: Map<string, string>) => list(ids).flatMap((id) => names.get(id) ?? []).join(", ");
const rangeText = (from: string, to: string) => `${from} to ${to}`;
const computed = (c: Computed) => (c?.kind === "range" ? rangeText(c.from, c.to) : computedText(c));

/** "640 of 1000", counted from the goal's start as its card is; "Done" or "Not done" for one item. */
function goalText(p: GoalProgress | undefined): string {
  if (!p || p.problem) return "";
  if (p.kind === "item") return p.done ? "Done" : "Not done";
  if (p.current === null || p.target === null) return "";
  const by = (p.kind === "count" || p.kind === "sum") && p.target > p.start ? p.start : 0;
  return `${p.current - by} of ${p.target - by}${p.unit ? ` ${p.unit}` : ""}`;
}

/** A cell's words: names instead of ids, plain numbers and YYYY-MM-DD days. */
function cellText(row: Row, col: BoardColumn, look: Lookups): string {
  const v = row.values[col.id];
  const scope = () => (col.scope === "subitem"
    ? { columns: look.subitemColumns, subitemColumns: [], subitemsOf: () => [], today: look.today }
    : { columns: look.itemColumns, subitemColumns: look.subitemColumns, subitemsOf: look.subitemsOf, today: look.today });
  switch (col.type) {
    case "created": return row.createdAt;
    case "last_updated": return row.updatedAt;
    case "item_id": return row.id;
    case "formula": return computed(formulaValue(row, col, scope()));
    case "rollup": return computed(rollupValue(row, col, scope()));
    case "goal": return goalText(look.goals.get(`${row.id}:${col.id}`));
    case "progress": {
      const subs = look.subitemsOf(row.id);
      const status = statusColumnOf(look.subitemColumns);
      if (!status || subs.length === 0) return "";
      const done = doneLabelIds(status);
      return `${Math.round((subs.filter((s) => done.has(s.values[status.id] as string)).length / subs.length) * 100)}%`;
    }
  }
  if (v === null || v === undefined) return "";
  switch (col.type) {
    case "status":
    case "priority": return named(col.settings.labels, [v as string]).join("");
    case "dropdown": return named(col.settings.options, list(v)).join(", ");
    case "tags": return list(v).join(", ");
    case "people": return through(v, look.emails);
    case "files": return through(v, look.fileNames);
    case "doc": return through(v, look.docTitles);
    case "date": {
      const { date, time } = v as { date: string; time?: string };
      return time ? `${date} ${time}` : date;
    }
    case "timeline": return rangeText((v as { from: string }).from, (v as { to: string }).to);
    case "checkbox": return v ? "Yes" : "No";
    case "link": return (v as { url: string }).url;
    case "location": return (v as { address: string }).address;
    default: return String(v);
  }
}

/** A board as rows in the layout monday.com exports, which Tuesday's own import reads back with its groups and subitems. */
export async function boardCsv(ctx: ActionContext, boardId: string): Promise<{ name: string; csv: string; items: number }> {
  const board = await boardDetail(ctx, boardId);
  const found = await ctx.tx.select({ item: items }).from(items).innerJoin(groups, eq(groups.id, items.groupId))
    .where(and(ctx.own(items), eq(items.boardId, board.id), isNull(items.deletedAt)))
    .orderBy(asc(groups.position), asc(items.position), asc(items.createdAt));
  const rows: Row[] = found.map(({ item: r }) => ({
    id: r.id, groupId: r.groupId, parentId: r.parentId, name: r.name, values: r.values,
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  }));
  const byParent = new Map<string, Row[]>();
  const byGroup = new Map<string, Row[]>();
  for (const row of rows) {
    const [into, key] = row.parentId === null ? [byGroup, row.groupId] as const : [byParent, row.parentId] as const;
    const list = into.get(key);
    if (list) list.push(row);
    else into.set(key, [row]);
  }

  const idsIn = (type: string) => [...new Set(board.columns.filter((c) => c.type === type).flatMap((c) => rows.flatMap((r) => list(r.values[c.id]))))];
  const docIds = idsIn("doc");
  const docRows = docIds.length
    ? await ctx.tx.select({ id: docs.id, title: docs.title }).from(docs).where(and(ctx.own(docs), inArray(docs.id, docIds), isNull(docs.deletedAt)))
    : [];
  const fileIds = idsIn("files");
  const fileRows = fileIds.length
    ? await ctx.tx.select({ id: files.id, name: files.name }).from(files).where(and(ctx.own(files), inArray(files.id, fileIds), isNull(files.deletedAt)))
    : [];
  const look: Lookups = {
    emails: new Map((await listMembers(ctx)).map((m) => [m.userId, m.email])),
    fileNames: new Map(fileRows.map((f) => [f.id, f.name])),
    docTitles: new Map(docRows.map((d) => [d.id, d.title])),
    goals: new Map((await boardProgress(ctx, board.id)).goals.map((g) => [`${g.itemId}:${g.columnId}`, g])),
    itemColumns: board.columns.filter((c) => c.scope === "item"),
    subitemColumns: board.columns.filter((c) => c.scope === "subitem"),
    subitemsOf: (id) => byParent.get(id) ?? [],
    today: await callerToday(ctx),
  };

  const out: string[][] = [[board.name]];
  board.groups.forEach((group, i) => {
    if (i > 0) out.push([]);
    out.push([group.name], ["Name", ...look.itemColumns.map((c) => c.title)]);
    for (const item of byGroup.get(group.id) ?? []) {
      out.push([item.name, ...look.itemColumns.map((c) => cellText(item, c, look))]);
      const subs = look.subitemsOf(item.id);
      if (subs.length === 0) continue;
      out.push(["Subitems", "Name", ...look.subitemColumns.map((c) => c.title)]);
      for (const sub of subs) out.push(["", sub.name, ...look.subitemColumns.map((c) => cellText(sub, c, look))]);
    }
  });
  return { name: board.name, csv: csvText(out), items: rows.length };
}
