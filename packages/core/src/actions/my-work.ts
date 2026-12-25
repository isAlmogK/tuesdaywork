import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { AI_CANDIDATES, FocusAnswer, focusPrompt, QuickAddAnswer, quickAddPrompt } from "../ai/prompts.ts";
import { aiClientFor, tryAi } from "../ai/runtime.ts";
import { myWorkDays, myWorkItems, notifications, userPrefs } from "../db/schema/my-work.ts";
import { validateValues } from "../columns/validate.ts";
import { boards, columns, groups, items } from "../db/schema/work.ts";
import { dateColumnOf, dateRollupColumns, dayOf, isDone, isOnHold, myWorkDate, myWorkDateColumns, priorityColumnOf, priorityName, priorityRank, firstOfType, statusColumnOf, type ColumnLike, type RollupDate } from "../my-work/assignment.ts";
import { rollupValue, type CColumn, type Scope } from "../computed/index.ts";
import { focusTier } from "../my-work-merge.ts";
import { BUCKETS, bucketOf, upcomingDays } from "../my-work/buckets.ts";
import { addDays, localDay, localHour } from "../my-work/days.ts";
import { boardColumns, loadMyItems, loadSubitems } from "../my-work/load.ts";
import { pickFocus, scoreItem } from "../my-work/score.ts";
import { SNOOZE_PRESETS, snoozeUntil } from "../my-work/snooze.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { meetingMinutes } from "../calendar/map.ts";
import { ColumnSchema, loadBoard, toColumn } from "./boards.ts";
import { loadMyEvents } from "./calendar.ts";
import { checkDocIds } from "./docs.ts";
import { checkGoalRefs } from "./goals.ts";
import { loadGroup } from "./groups.ts";
import { ItemSchema, itemsCreate, loadItem } from "./items.ts";
import { listMembers } from "./members.ts";
import { effectiveTimeZone, loadPrefs, prefsUpdate } from "./prefs.ts";

const Id = z.uuid();
const BUCKET_KEYS = ["overdue", "today", "this_week", "next_week", "later", "no_date"] as const;

export const MyWorkItemSchema = z.object({
  id: z.string(), name: z.string(), boardId: z.string(), boardName: z.string(), groupId: z.string(),
  parentId: z.string().nullable(), parentName: z.string().nullable(), values: z.record(z.string(), z.unknown()),
  date: z.string().nullable(),
  /** The start of the range the date came from (a Timeline, or a range Rollup over subitems), else null. */
  dateStart: z.string().nullable(), statusColumnId: z.string().nullable(), priorityColumnId: z.string().nullable(),
  dateColumnId: z.string().nullable(), priorityRank: z.number().nullable(), done: z.boolean(),
  snoozedUntil: z.string().nullable(), score: z.number(), reasons: z.array(z.string()), bucket: z.enum(BUCKET_KEYS),
});
export type MyWorkItem = z.infer<typeof MyWorkItemSchema>;

export const MyWorkSchema = z.object({
  userId: z.string(),
  today: z.string(),
  timeZone: z.string(),
  items: z.array(MyWorkItemSchema),
  focus: z.array(z.object({ itemId: z.string(), reason: z.string() })),
  brief: z.string().nullable(),
  source: z.enum(["ai", "rules"]),
  aiPending: z.boolean(),
  plan: z.object({ itemIds: z.array(z.string()).nullable(), plannedAt: z.string().nullable(), shutdownAt: z.string().nullable() }),
  buckets: z.array(z.object({ key: z.enum(BUCKET_KEYS), label: z.string(), itemIds: z.array(z.string()) })),
  upcoming: z.array(z.object({ day: z.string(), itemIds: z.array(z.string()) })),
  later: z.array(z.string()),
  /** Items whose status counts as on hold: in `items`, but not in Focus, buckets, upcoming or later. By date, then name. */
  onHold: z.array(z.string()),
  boards: z.array(z.object({ id: z.string(), name: z.string(), columns: z.array(ColumnSchema) })),
});
export type MyWork = z.infer<typeof MyWorkSchema>;

export type DayRow = typeof myWorkDays.$inferSelect;

/** The AI may run for today from 5:00 local time, once. Tests set 0 so they don't depend on the clock. */
let aiEarliestHour = 5;
export function setAiEarliestHour(hour: number) {
  aiEarliestHour = hour;
}

export async function loadDay(ctx: ActionContext, day: string): Promise<DayRow | undefined> {
  const [row] = await ctx.tx.select().from(myWorkDays)
    .where(and(ctx.own(myWorkDays), eq(myWorkDays.userId, ctx.actor.userId), eq(myWorkDays.day, day)));
  return row;
}

export async function saveDay(ctx: ActionContext, day: string, patch: Partial<Omit<DayRow, "accountId" | "userId" | "day">>) {
  await ctx.tx.insert(myWorkDays).values({ accountId: ctx.accountId, userId: ctx.actor.userId, day, ...patch })
    .onConflictDoUpdate({ target: [myWorkDays.accountId, myWorkDays.userId, myWorkDays.day], set: patch });
}

const asColumns = (rows: { id: string; type: string; title: string; scope: "item" | "subitem"; position: number; settings: Record<string, unknown> }[]): ColumnLike[] => rows;

/** Everything My Work shows, for the calling user, at `now`. */
export async function buildMyWork(ctx: ActionContext, now: Date): Promise<MyWork> {
  const userId = ctx.actor.userId;
  const prefs = await loadPrefs(ctx);
  const timeZone = effectiveTimeZone(prefs);
  const today = localDay(now, timeZone);
  // Boards hidden from my My Work (myWork.hideBoard) are left out of everything below.
  const hiddenBoards = new Set(prefs.hiddenBoardIds);
  const rows = (await loadMyItems(ctx, userId)).filter((r) => !hiddenBoards.has(r.item.boardId));
  const colsByBoard = await boardColumns(ctx, [...new Set(rows.map((r) => r.item.boardId))]);
  const ids = rows.map((r) => r.item.id);

  const state = ids.length
    ? await ctx.tx.select().from(myWorkItems).where(and(ctx.own(myWorkItems), eq(myWorkItems.userId, userId), inArray(myWorkItems.itemId, ids)))
    : [];
  const stateById = new Map(state.map((s) => [s.itemId, s]));
  const recent = ids.length
    ? await ctx.tx.select().from(notifications).where(and(
        ctx.own(notifications), eq(notifications.userId, userId), inArray(notifications.itemId, ids),
        gte(notifications.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
      )).orderBy(desc(notifications.createdAt))
    : [];

  // A top-level item with no date of its own reads its board's date Rollup over its subitems: load those subitems.
  const rollupBoards = new Set([...colsByBoard].filter(([, cols]) => dateRollupColumns(asColumns(cols)).length > 0).map(([id]) => id));
  const subitems = await loadSubitems(ctx, rows.filter((r) => !r.item.parentId && rollupBoards.has(r.item.boardId)).map((r) => r.item.id));
  const scopeOf = new Map([...rollupBoards].map((id) => {
    const all = colsByBoard.get(id) ?? [];
    const scope: Scope = {
      columns: all.filter((c) => c.scope === "item"), subitemColumns: all.filter((c) => c.scope === "subitem"),
      subitemsOf: (itemId) => subitems.get(itemId) ?? [], today,
    };
    return [id, scope] as const;
  }));

  const items: MyWorkItem[] = [];
  const held = new Set<string>();
  for (const { item, boardName, parentName } of rows) {
    const scope = item.parentId ? "subitem" : "item";
    const cols = asColumns((colsByBoard.get(item.boardId) ?? []).filter((c) => c.scope === scope));
    if (isDone(item.values, cols)) continue;
    if (isOnHold(item.values, cols)) held.add(item.id);
    const s = stateById.get(item.id);
    const snoozed = s?.snoozedUntil && s.snoozedUntil > now ? s.snoozedUntil : null;
    const snoozeEndedToday = Boolean(s?.snoozedUntil && s.snoozedUntil <= now && localDay(s.snoozedUntil, timeZone) === today);
    const scope2 = item.parentId ? undefined : scopeOf.get(item.boardId);
    const citem = { id: item.id, values: item.values, createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString() };
    const readRollup = scope2
      ? (c: ColumnLike): RollupDate | null => {
          const v = rollupValue(citem, c as unknown as CColumn, scope2);
          return v?.kind === "date" || v?.kind === "range" ? v : null;
        }
      : undefined;
    const dated = myWorkDate(item.values, cols, readRollup);
    const date = dated?.date ?? null;
    const dateStart = dated?.start ?? null;
    const mine = recent.filter((n) => n.itemId === item.id);
    const { score, reasons } = scoreItem({
      date,
      start: dateStart,
      priorityRank: priorityRank(item.values, cols),
      priorityName: priorityName(item.values, cols),
      assignedAt: mine.find((n) => n.kind === "assigned")?.createdAt.toISOString() ?? null,
      unreadMention: mine.some((n) => n.kind === "mention" && !n.readAt && !n.clearedAt),
      snoozeEndedToday,
    }, today, now);
    items.push({
      id: item.id, name: item.name, boardId: item.boardId, boardName, groupId: item.groupId,
      parentId: item.parentId, parentName, values: item.values, date, dateStart,
      statusColumnId: statusColumnOf(cols)?.id ?? null,
      priorityColumnId: priorityColumnOf(cols)?.id ?? null,
      dateColumnId: dated?.column.id ?? dateColumnOf(item.values, cols)?.id ?? null,
      priorityRank: priorityRank(item.values, cols), done: false,
      snoozedUntil: snoozed?.toISOString() ?? null, score, reasons, bucket: bucketOf(date, today),
    });
  }
  items.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || b.score - a.score || a.name.localeCompare(b.name));

  const day = await loadDay(ctx, today);
  const active = items.filter((i) => !held.has(i.id));
  const awake = active.filter((i) => !i.snoozedUntil);
  // Focus is today's work: due today or running today (focusTier). Overdue items have their own section above Focus.
  // An accepted plan is kept as is.
  const focusable = awake.filter((i) => i.bucket !== "overdue" && focusTier(i, today) < 2);
  const plan = day?.plan ?? null;
  const focusIds = plan
    ? plan.filter((id) => awake.some((i) => i.id === id))
    : day?.source === "ai" && day.reasons.length > 0
      ? day.reasons.map((r) => r.itemId).filter((id) => focusable.some((i) => i.id === id))
      : pickFocus(focusable.map((i) => ({ id: i.id, score: i.score, date: i.date, dateStart: i.dateStart, parentId: i.parentId })), today);
  const reasonOf = (id: string) => day?.reasons.find((r) => r.itemId === id)?.reason ?? (items.find((i) => i.id === id)?.reasons.join(" · ") || "Today");

  const aiPending = !day?.aiRanAt && localHour(now, timeZone) >= aiEarliestHour && (await aiClientFor(ctx)) !== null;
  const days = upcomingDays(today);
  const boardIds = [...colsByBoard.keys()];

  return {
    userId, today, timeZone, items,
    focus: focusIds.map((itemId) => ({ itemId, reason: reasonOf(itemId) })),
    brief: day?.brief ?? null,
    source: day?.source ?? "rules",
    aiPending,
    plan: { itemIds: plan, plannedAt: day?.plannedAt?.toISOString() ?? null, shutdownAt: day?.shutdownAt?.toISOString() ?? null },
    buckets: BUCKETS.map((b) => ({ ...b, itemIds: active.filter((i) => i.bucket === b.key && !(b.key === "today" && i.snoozedUntil)).map((i) => i.id) })),
    upcoming: days.map((d) => ({ day: d, itemIds: active.filter((i) => i.date === d).map((i) => i.id) })),
    later: active.filter((i) => i.date !== null && i.date > days[days.length - 1]!).map((i) => i.id),
    onHold: items.filter((i) => held.has(i.id))
      .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.name.localeCompare(b.name)).map((i) => i.id),
    boards: boardIds.map((id) => ({ id, name: rows.find((r) => r.item.boardId === id)!.boardName, columns: (colsByBoard.get(id) ?? []).map(toColumn) })),
  };
}

export const myWorkGet = defineAction({
  name: "myWork.get",
  description: "Your My Work: today's Focus (up to 7 items with reasons: due today or running today; never overdue, undated or later ones unless planned), all your open items in date buckets, the next 14 days, today's plan and brief.",
  input: z.object({}),
  output: MyWorkSchema,
  kind: "read",
  role: "member",
  run: (ctx) => buildMyWork(ctx, new Date()),
});

async function upsertItemState(ctx: ActionContext, itemId: string, set: { snoozedUntil?: Date | null }) {
  await loadItem(ctx, itemId);
  await ctx.tx.insert(myWorkItems).values({ accountId: ctx.accountId, userId: ctx.actor.userId, itemId, ...set, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [myWorkItems.userId, myWorkItems.itemId], set: { ...set, updatedAt: new Date() } });
  ctx.emit("my_work.changed", { myWorkUserId: ctx.actor.userId });
}

export const myWorkSnooze = defineAction({
  name: "myWork.snooze",
  description: "Hide an item from your Focus and Today until a time: preset later_today (+3 h), tomorrow (9:00) or next_week (Monday 9:00), or an ISO time in until. until: null unsnoozes.",
  input: z.object({ itemId: Id, preset: z.enum(SNOOZE_PRESETS).optional(), until: z.iso.datetime({ offset: true }).nullable().optional() }),
  output: z.object({ itemId: z.string(), snoozedUntil: z.string().nullable() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if ((input.preset === undefined) === (input.until === undefined)) throw invalid("Give either preset or until");
    const tz = effectiveTimeZone(await loadPrefs(ctx));
    const until = input.preset ? snoozeUntil(input.preset, new Date(), tz) : input.until ? new Date(input.until) : null;
    await upsertItemState(ctx, input.itemId, { snoozedUntil: until });
    return { itemId: input.itemId, snoozedUntil: until?.toISOString() ?? null };
  },
});

export const myWorkHideBoard = defineAction({
  name: "myWork.hideBoard",
  description: "Hide a board from your own My Work (hidden: true) or show it again (hidden: false). Its items leave your items, Focus, Plan my day and Upcoming; teammates are not affected. prefs.get lists the hidden boards.",
  input: z.object({ boardId: Id, hidden: z.boolean() }),
  output: z.object({ boardId: z.string(), hidden: z.boolean() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    const id = sql`${board.id}::uuid`;
    const list = sql`array_remove(${userPrefs.hiddenBoardIds}, ${id})`;
    await ctx.tx.insert(userPrefs)
      .values({ accountId: ctx.accountId, userId: ctx.actor.userId, hiddenBoardIds: input.hidden ? [board.id] : [], updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [userPrefs.accountId, userPrefs.userId],
        set: { hiddenBoardIds: input.hidden ? sql`array_append(${list}, ${id})` : list, updatedAt: new Date() },
      });
    ctx.emit("my_work.changed", { myWorkUserId: ctx.actor.userId });
    return { boardId: board.id, hidden: input.hidden };
  },
});

/** Runs today's AI pick once (from 5:00 local). Saves rules when there is no key or the call fails. */
export const myWorkRefresh = defineAction({
  name: "myWork.refresh",
  description: "Make today's Focus reasons and two-line brief with AI (once a day; falls back to rules). Returns My Work.",
  input: z.object({}),
  output: MyWorkSchema,
  kind: "write",
  role: "member",
  async run(ctx) {
    const now = new Date();
    const work = await buildMyWork(ctx, now);
    if (!work.aiPending) return work;
    const held = new Set(work.onHold);
    const candidates = work.items.filter((i) => !i.snoozedUntil && !held.has(i.id) && i.bucket !== "overdue" && focusTier(i, work.today) < 2).sort((a, b) => b.score - a.score).slice(0, AI_CANDIDATES);
    const client = await aiClientFor(ctx);
    const answer = client && candidates.length ? await tryAi(() => client.json({ ...focusPrompt(candidates, work.today), schema: FocusAnswer })) : null;
    const allowed = new Set(candidates.map((i) => i.id));
    const seen = new Set<string>();
    const picks = (answer?.focus ?? []).filter((f) => allowed.has(f.itemId) && !seen.has(f.itemId) && seen.add(f.itemId));
    if (answer && picks.length) {
      await saveDay(ctx, work.today, { reasons: picks, brief: answer.brief, source: "ai", aiRanAt: now });
    } else {
      await saveDay(ctx, work.today, { aiRanAt: now, source: "rules" });
    }
    return buildMyWork(ctx, now);
  },
});

export const myWorkPlanDay = defineAction({
  name: "myWork.planDay",
  description: "Suggest today's plan: the AI's Focus when it ran today, otherwise the rule-based Focus, shorter when Google Calendar shows meetings today (meetingMinutes). Nothing is saved; accept with myWork.acceptPlan.",
  input: z.object({}),
  output: z.object({
    itemIds: z.array(z.string()), reasons: z.record(z.string(), z.string()), source: z.enum(["ai", "rules"]),
    meetingMinutes: z.number().int(),
  }),
  kind: "read",
  role: "member",
  async run(ctx) {
    const now = new Date();
    const work = await buildMyWork(ctx, now);
    // Google must never break planning: any failure counts as no meetings.
    let minutes = 0;
    try {
      const mine = await loadMyEvents(ctx, now);
      minutes = meetingMinutes(mine.events, mine.today, now);
    } catch { /* ignore */ }
    const focus = work.focus.slice(0, Math.max(3, 7 - Math.floor(minutes / 60)));
    return { itemIds: focus.map((f) => f.itemId), reasons: Object.fromEntries(focus.map((f) => [f.itemId, f.reason])), source: work.source, meetingMinutes: minutes };
  },
});

export const myWorkAcceptPlan = defineAction({
  name: "myWork.acceptPlan",
  description: "Save today's plan: an ordered list of your item ids (up to 20). Focus then shows the plan.",
  input: z.object({ itemIds: z.array(Id).max(20) }),
  output: MyWorkSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const now = new Date();
    const work = await buildMyWork(ctx, now);
    const mine = new Set(work.items.map((i) => i.id));
    const bad = input.itemIds.filter((id) => !mine.has(id));
    if (bad.length) throw invalid(`Not in your open items: ${bad.join(", ")}`);
    await saveDay(ctx, work.today, { plan: [...new Set(input.itemIds)], plannedAt: now });
    ctx.emit("my_work.changed", { myWorkUserId: ctx.actor.userId });
    return buildMyWork(ctx, now);
  },
});

const Named = z.object({ id: z.string(), name: z.string() });

/** Today's done and unfinished items. With a plan: the plan's items. Without: my items marked done today, and Focus. */
async function shutdownReview(ctx: ActionContext, work: MyWork) {
  const plan = (await loadDay(ctx, work.today))?.plan ?? null;
  const held = new Set(work.onHold);
  const open = new Set(work.items.map((i) => i.id));
  if (plan) {
    const rows = plan.length
      ? await ctx.tx.select({ id: items.id, name: items.name }).from(items).where(and(ctx.own(items), inArray(items.id, plan)))
      : [];
    // On-hold items are neither done nor unfinished: they're left out.
    const named = plan.filter((id) => !held.has(id)).flatMap((id) => rows.filter((r) => r.id === id));
    return { done: named.filter((r) => !open.has(r.id)), unfinished: named.filter((r) => open.has(r.id)) };
  }
  const mine = await loadMyItems(ctx, ctx.actor.userId);
  const colsByBoard = await boardColumns(ctx, [...new Set(mine.map((r) => r.item.boardId))]);
  const done = mine
    .filter(({ item }) => {
      const scope = item.parentId ? "subitem" : "item";
      const cols = asColumns((colsByBoard.get(item.boardId) ?? []).filter((c) => c.scope === scope));
      return isDone(item.values, cols) && localDay(item.updatedAt, work.timeZone) === work.today;
    })
    .sort((a, b) => a.item.updatedAt.getTime() - b.item.updatedAt.getTime())
    .map(({ item }) => ({ id: item.id, name: item.name }));
  const byId = new Map(work.items.map((i) => [i.id, i.name]));
  const unfinished = work.focus.map((f) => ({ id: f.itemId, name: byId.get(f.itemId)! }));
  return { done, unfinished };
}

export const myWorkShutdown = defineAction({
  name: "myWork.shutdown",
  description: "End the day: lists what got done today and what is unfinished (today's plan, or with no plan your items marked done today and today's Focus). With confirm: true, unfinished items become tomorrow's plan (due dates do not change).",
  input: z.object({ confirm: z.boolean().default(false) }),
  output: z.object({ done: z.array(Named), unfinished: z.array(Named), movedTo: z.string().nullable() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const now = new Date();
    const work = await buildMyWork(ctx, now);
    const { done, unfinished } = await shutdownReview(ctx, work);
    if (!input.confirm) return { done, unfinished, movedTo: null };
    const tomorrow = addDays(work.today, 1);
    const existing = (await loadDay(ctx, tomorrow))?.plan ?? [];
    await saveDay(ctx, tomorrow, { plan: [...new Set([...unfinished.map((u) => u.id), ...existing])], plannedAt: now });
    await saveDay(ctx, work.today, { shutdownAt: now });
    ctx.emit("my_work.changed", { myWorkUserId: ctx.actor.userId });
    return { done, unfinished, movedTo: tomorrow };
  },
});

const ParsedSchema = z.object({
  boardId: z.string(), boardName: z.string(), groupId: z.string().nullable(), name: z.string(),
  date: z.string().nullable(), priorityLabelId: z.string().nullable(), personIds: z.array(z.string()),
});

/** quickAdd's explicit values: every key is one of the board's item columns, checked like items.create checks them.
 *  An id the account can't see is not_found (another account's column looks the same as no column). */
async function explicitValues(ctx: ActionContext, boardId: string, values: Record<string, unknown>, members: Set<string>) {
  const ids = Object.keys(values);
  if (ids.length === 0) return {};
  const notId = ids.find((id) => !Id.safeParse(id).success);
  if (notId !== undefined) throw invalid(`Unknown column ${notId}. values is keyed by column id (see boards.get)`);
  const rows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.id, ids)));
  if (rows.length !== ids.length) throw notFound("Column");
  const stray = rows.find((c) => c.boardId !== boardId || c.scope !== "item");
  if (stray) throw invalid(`${stray.title} is not an item column on this board`);
  const cleaned = validateValues(rows, values, members);
  await checkDocIds(ctx, rows, cleaned);
  await checkGoalRefs(ctx, rows, cleaned);
  return cleaned;
}

export const myWorkQuickAdd = defineAction({
  name: "myWork.quickAdd",
  description: "Add an item from one line of plain words. With AI it picks the board, group, date, priority and people; without AI it goes to your default board. boardId puts it on that board (AI then picks only the group, date, priority and people) and makes it your default board. date (YYYY-MM-DD) sets the date in the board's first column My Work reads (a Timeline gets a one-day range) and wins over a date in the text. defaultDate (YYYY-MM-DD) is used only when neither date nor the text gives one (My Work's add rows send their section's date). You are assigned when the board has a People column (assigned says whether you were); assignMe: false leaves you out, and people named in the text are still assigned. groupId (needs boardId) puts it in that group instead of the board's first group; a group on another board is not_found. values (needs boardId) sets column values keyed by the board's item column ids, checked like items.create (see boards.get); they win over anything parsed from the text and over date. People in the first People column are added to you when assignMe is on (a one-person column keeps the pick). preview: true parses and checks without creating.",
  input: z.object({
    text: z.string().trim().min(1).max(500), boardId: Id.optional(), groupId: Id.optional(), date: z.iso.date().optional(),
    defaultDate: z.iso.date().optional(),
    values: z.record(z.string(), z.unknown()).optional(), assignMe: z.boolean().default(true), preview: z.boolean().default(false),
  }),
  output: z.object({ parsed: ParsedSchema, source: z.enum(["ai", "rules"]), assigned: z.boolean(), item: ItemSchema.nullable() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if ((input.groupId || input.values) && !input.boardId) throw invalid("groupId and values need boardId: they belong to one board");
    const prefs = await loadPrefs(ctx);
    const today = localDay(new Date(), effectiveTimeZone(prefs));
    const forced = input.boardId ? await loadBoard(ctx, input.boardId) : null;
    const liveBoards = forced
      ? [{ id: forced.id, name: forced.name }]
      : await ctx.tx.select({ id: boards.id, name: boards.name }).from(boards)
        .where(and(ctx.own(boards), isNull(boards.deletedAt))).orderBy(asc(boards.createdAt));
    const colsByBoard = await boardColumns(ctx, liveBoards.map((b) => b.id));
    const groupRows = liveBoards.length
      ? await ctx.tx.select().from(groups).where(and(ctx.own(groups), inArray(groups.boardId, liveBoards.map((b) => b.id)))).orderBy(asc(groups.position))
      : [];
    const members = await listMembers(ctx);
    const memberIds = new Set(members.map((m) => m.userId));
    if (forced && input.groupId && (await loadGroup(ctx, input.groupId)).boardId !== forced.id) throw notFound("Group");
    const explicit = forced && input.values ? await explicitValues(ctx, forced.id, input.values, memberIds) : {};
    const prioritiesOf = (boardId: string) => {
      const col = priorityColumnOf(asColumns((colsByBoard.get(boardId) ?? []).filter((c) => c.scope === "item")));
      return { col, labels: (col?.settings.labels as { id: string; name: string }[] | undefined) ?? [] };
    };

    let parsed: z.infer<typeof ParsedSchema> | null = null;
    let source: "ai" | "rules" = "rules";
    const client = await aiClientFor(ctx);
    if (client && liveBoards.length) {
      const answer = await tryAi(() => client.json({
        ...quickAddPrompt(input.text, {
          today, me: ctx.actor.userId, defaultBoardId: forced?.id ?? prefs.defaultBoardId,
          boards: liveBoards.map((b) => ({ id: b.id, name: b.name, groups: groupRows.filter((g) => g.boardId === b.id).map((g) => ({ id: g.id, name: g.name })), priorities: prioritiesOf(b.id).labels })),
          members: members.map((m) => ({ userId: m.userId, name: m.name })),
        }),
        schema: QuickAddAnswer,
      }));
      const board = liveBoards.find((b) => b.id === answer?.boardId);
      if (answer && board) {
        source = "ai";
        parsed = {
          boardId: board.id, boardName: board.name,
          groupId: groupRows.some((g) => g.id === answer.groupId && g.boardId === board.id) ? answer.groupId : null,
          name: answer.name.trim() || input.text,
          date: z.iso.date().safeParse(answer.date).success ? answer.date : null,
          priorityLabelId: prioritiesOf(board.id).labels.some((l) => l.id === answer.priority) ? answer.priority : null,
          personIds: answer.personIds.filter((id) => memberIds.has(id)),
        };
      }
    }
    if (!parsed) {
      const board = liveBoards.find((b) => b.id === (forced?.id ?? prefs.defaultBoardId));
      if (!board) throw invalid("Choose a default board for quick add in Settings → Preferences");
      parsed = { boardId: board.id, boardName: board.name, groupId: null, name: input.text, date: null, priorityLabelId: null, personIds: [] };
    }
    // Precedence: defaultDate, then the text, then groupId and date, then explicit values.
    if (input.groupId) parsed.groupId = input.groupId;
    if (input.date) parsed.date = input.date;
    else if (!parsed.date && input.defaultDate) parsed.date = input.defaultDate;
    const cols = asColumns((colsByBoard.get(parsed.boardId) ?? []).filter((c) => c.scope === "item"));
    const people = firstOfType(cols, "people");
    // The date goes where My Work reads it (the board's first My Work date column), not just the first Date column.
    const dateCol = myWorkDateColumns(cols)[0];
    const prio = priorityColumnOf(cols);
    if (dateCol && dateCol.id in explicit) parsed.date = dayOf(explicit, dateCol);
    if (prio && prio.id in explicit) parsed.priorityLabelId = (explicit[prio.id] as string | null) ?? null;
    const picked = people && people.id in explicit ? ((explicit[people.id] as string[] | null) ?? []) : null;
    if (picked) parsed.personIds = picked;
    // assignMe: false only leaves the caller out; people picked from the text or in values are still assigned. A
    // one-person column keeps an explicit pick rather than refusing the pair.
    const personIds = people?.settings.multiple === false && picked?.length
      ? picked
      : [...new Set([...(input.assignMe ? [ctx.actor.userId] : []), ...parsed.personIds])];
    const assigned = people !== undefined && personIds.includes(ctx.actor.userId);
    if (input.preview) return { parsed, source, assigned, item: null };

    const values: Record<string, unknown> = {};
    // null, not absent: the column may fill in the creator (defaultToCreator), and assignMe: false said not to.
    if (people) values[people.id] = personIds.length ? personIds : null;
    if (dateCol && parsed.date) values[dateCol.id] = dateCol.type === "timeline" ? { from: parsed.date, to: parsed.date } : { date: parsed.date };
    if (prio && parsed.priorityLabelId) values[prio.id] = parsed.priorityLabelId;
    for (const [columnId, value] of Object.entries(explicit)) {
      if (columnId === people?.id) continue;
      if (value === null) delete values[columnId];
      else values[columnId] = value;
    }
    const item = await itemsCreate.run(ctx, { boardId: parsed.boardId, groupId: parsed.groupId ?? undefined, name: parsed.name, values });
    if (forced) await prefsUpdate.run(ctx, { defaultBoardId: forced.id });
    return { parsed, source, assigned, item };
  },
});
