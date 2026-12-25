import { and, eq, inArray, isNull } from "drizzle-orm";
import { memberIds } from "../actions/members.ts";
import {
  CREATOR, ENGAGED, INTERESTS, isEmailAddress, isFieldCondition, MAIL_ACTION_TYPES, REPLY_FIELD_OPS, REPLY_LABEL_FIELD, REPLY_LABELS, SCHEDULE_ACTION_TYPES, TODAY,
  type RuleShape,
} from "../automation-text.ts";
import { type ColumnLike, validateValues } from "../columns/validate.ts";
import { forms } from "../db/schema/forms.ts";
import { lookupSources } from "../db/schema/lookup.ts";
import { boards, columns, groups } from "../db/schema/work.ts";
import { invalid, TuesdayError } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { isRunValue, splitValues, usesSenderEmail } from "./templates.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONTAINS_TYPES = new Set(["text", "long_text", "tags", "people"]);
const SCHEDULE_ACTIONS: readonly string[] = SCHEDULE_ACTION_TYPES;
const MAIL_ACTIONS: readonly string[] = MAIL_ACTION_TYPES;
const REPLY_OPS: readonly string[] = REPLY_FIELD_OPS;
const REPLY_VALUES: readonly string[] = [...REPLY_LABELS, ENGAGED];

/**
 * Checks every column, group, label and person in a rule against the board and the team. Throws invalid with
 * details.fields: { "<path>": "<what is wrong>" }, with paths like trigger.columnId, conditions.0.value or actions.1.groupId.
 */
export async function validateRule(ctx: ActionContext, boardId: string, rule: Pick<RuleShape, "trigger" | "conditions" | "actions">): Promise<void> {
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId)));
  const groupRows = await ctx.tx.select({ id: groups.id }).from(groups).where(and(ctx.own(groups), eq(groups.boardId, boardId)));
  const groupIds = new Set(groupRows.map((g) => g.id));
  const members = await memberIds(ctx);
  const itemCols = cols.filter((c) => c.scope === "item");
  const subCols = cols.filter((c) => c.scope === "subitem");
  // Other boards the rule names: move_to_board, create_item elsewhere, and the moved_to_board trigger's source.
  const t0 = rule.trigger;
  const targets = [...new Set([
    ...rule.actions.flatMap((a) => (a.type === "move_to_board" || (a.type === "create_item" && a.boardId && a.boardId !== boardId) ? [a.boardId!] : [])),
    ...(t0.type === "moved_to_board" && t0.fromBoardId ? [t0.fromBoardId] : []),
  ])];
  const liveBoards = targets.length
    ? new Set((await ctx.tx.select({ id: boards.id }).from(boards).where(and(ctx.own(boards), inArray(boards.id, targets), isNull(boards.deletedAt)))).map((b) => b.id))
    : new Set<string>();
  const targetGroups = targets.length
    ? await ctx.tx.select({ id: groups.id, boardId: groups.boardId }).from(groups).where(and(ctx.own(groups), inArray(groups.boardId, targets)))
    : [];
  const targetCols = targets.length
    ? await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, targets), eq(columns.scope, "item")))
    : [];
  const formOnBoard = t0.type === "item_created" && t0.formId
    ? (await ctx.tx.select({ id: forms.id }).from(forms).where(and(ctx.own(forms), eq(forms.id, t0.formId), eq(forms.boardId, boardId)))).length > 0
    : true;
  const lookupKnown = t0.type === "email_from_unknown" && t0.lookup
    ? (await ctx.tx.select({ id: lookupSources.id }).from(lookupSources).where(and(ctx.own(lookupSources), eq(lookupSources.id, t0.lookup.sourceId)))).length > 0
    : true;
  const fields: Record<string, string> = {};
  const fail = (path: string, message: string) => { fields[path] ??= message; };

  const column = (path: string, id: string, types?: string[]): ColumnLike | undefined => {
    const col = itemCols.find((c) => c.id === id);
    if (!col) return void fail(path, `No column ${id} on this board. Call boards.get for column ids.`);
    if (types && !types.includes(col.type)) return void fail(path, `${col.title} is a ${col.type} column; this needs a ${types.join(" or ")} column.`);
    return col;
  };
  const values = (path: string, scopeCols: ColumnLike[], v: Record<string, unknown>) => {
    // A Goal cell is set up by a person (or an agent through items.update), never by a rule; rules can only check if it's empty.
    const goal = scopeCols.find((c) => c.type === "goal" && c.id in v);
    if (goal) return fail(path, `Rules can't set or match a Goal column's value. Use is empty or is not empty for ${goal.title}.`);
    try {
      validateValues(scopeCols, v, members);
    } catch (err) {
      fail(path, err instanceof TuesdayError ? err.message : String(err));
    }
  };
  const value = (path: string, col: ColumnLike, v: unknown) => {
    if (v === undefined) return fail(path, `Pick a value for ${col.title}.`);
    values(path, [col], { [col.id]: v });
  };
  const group = (path: string, id: string) => {
    if (!groupIds.has(id)) fail(path, `No group ${id} on this board. Call boards.get for group ids.`);
  };
  const member = (path: string, id: string) => {
    if (!members.has(id)) fail(path, `${id} is not a member of this team. Call members.list for user ids.`);
  };
  /** A live board of the team other than this one, and a group on it. */
  const otherBoardGroup = (path: string, targetId: string, groupId: string): boolean => {
    if (!liveBoards.has(targetId)) {
      fail(`${path}.boardId`, `No board ${targetId} in this team. Call boards.list for board ids.`);
      return false;
    }
    if (!targetGroups.some((g) => g.id === groupId && g.boardId === targetId)) {
      fail(`${path}.groupId`, `No group ${groupId} on that board. Call boards.get for its group ids.`);
      return false;
    }
    return true;
  };

  const t = rule.trigger;
  const isSchedule = t.type === "schedule";
  const isMail = t.type === "email_from_unknown";
  /** A reply on an item: an item trigger whose text and Date values may also use the reply's variables. */
  const isReply = t.type === "email_received";
  if (t.type === "email_from_unknown" && t.lookup && !lookupKnown) fail("trigger.lookup.sourceId", `No lookup ${t.lookup.sourceId} in this team. Add one in Settings → Email.`);
  /** An email rule's item or subitem values: plain ones are checked now, variables only for their names. */
  let setsSenderEmail = false;
  const mailValues = (path: string, scopeCols: ColumnLike[], v: Record<string, unknown>) => {
    const split = splitValues(scopeCols, v);
    for (const problem of split.problems) fail(path, problem);
    if (Object.keys(split.fixed).length) values(path, scopeCols, split.fixed);
    if (usesSenderEmail(scopeCols, v)) setsSenderEmail = true;
  };
  if (t.type === "column_changed") {
    const col = column("trigger.columnId", t.columnId);
    // A Files change emits item.updated without per-column values, so the rule could never match.
    if (col?.type === "files") fail("trigger.columnId", "Rules can't watch Files columns.");
    else if (col && t.to !== undefined) value("trigger.to", col, t.to);
  }
  if (t.type === "moved_to_group") group("trigger.groupId", t.groupId);
  if (t.type === "date_arrives") column("trigger.columnId", t.columnId, ["date"]);
  if (!formOnBoard) fail("trigger.formId", `No form ${t.type === "item_created" ? t.formId : ""} on this board. Call forms.list for form ids.`);
  if (t.type === "moved_to_board" && t.fromBoardId) {
    if (t.fromBoardId === boardId) fail("trigger.fromBoardId", "Pick another board: an item can't be moved to the board it's on.");
    else if (!liveBoards.has(t.fromBoardId)) fail("trigger.fromBoardId", `No board ${t.fromBoardId} in this team. Call boards.list for board ids.`);
  }

  if (isSchedule && rule.conditions.length) fail("conditions", "Schedule rules have no item, so they can't have conditions.");
  rule.conditions.forEach((c, i) => {
    const p = `conditions.${i}`;
    if (isFieldCondition(c) && c.field === REPLY_LABEL_FIELD) {
      if (!isMail && !isReply) return fail(`${p}.field`, "AI label conditions work only on rules that start with an email or a reply.");
      if (!REPLY_OPS.includes(c.op)) return fail(`${p}.op`, "AI label conditions use is or is not.");
      if (typeof c.value !== "string" || !REPLY_VALUES.includes(c.value)) fail(`${p}.value`, `Use one of: ${REPLY_VALUES.join(", ")}.`);
      return;
    }
    if (isFieldCondition(c)) {
      if (t.type !== "email_from_unknown") return fail(`${p}.field`, "Lookup conditions work only on rules that start with an email from someone not on this board.");
      if (!t.lookup) return fail(`${p}.field`, "Add a lookup to the trigger first: without one there is nothing to check.");
      if (c.op === "is_empty" || c.op === "is_not_empty") return;
      if (typeof c.value !== "string" || c.value === "") return fail(`${p}.value`, "Type what to compare with.");
      if (c.field === "lookup.interest" && c.op !== "contains" && !(INTERESTS as readonly string[]).includes(c.value)) fail(`${p}.value`, `Interest is one of: ${INTERESTS.join(", ")}.`);
      return;
    }
    if (isMail) return fail(`${p}.columnId`, "A rule that starts with an email has no item yet. Use lookup conditions.");
    const col = column(`${p}.columnId`, c.columnId);
    if (!col || c.op === "is_empty" || c.op === "is_not_empty") return;
    if (c.op === "before" || c.op === "after" || col.type === "date") {
      if (col.type !== "date") return fail(`${p}.op`, `${c.op} works only on date columns.`);
      if (c.value !== TODAY && !(typeof c.value === "string" && DATE.test(c.value))) fail(`${p}.value`, `Use a date like 2026-01-31, or "today".`);
      return;
    }
    if (c.op === "contains") {
      if (!CONTAINS_TYPES.has(col.type)) return fail(`${p}.op`, "contains works on Text, Long text, Tags and People columns.");
      if (typeof c.value !== "string" || c.value === "") return fail(`${p}.value`, "contains needs some text, a tag or a user id.");
      if (col.type === "people") member(`${p}.value`, c.value);
      return;
    }
    value(`${p}.value`, col, c.value);
  });

  let createdItem = false;
  rule.actions.forEach((a, i) => {
    const p = `actions.${i}`;
    if (a.type === "reply_summary" && !isSchedule) return fail(`${p}.type`, "The replies summary runs on a schedule.");
    if (isSchedule && !SCHEDULE_ACTIONS.includes(a.type)) {
      return fail(`${p}.type`, "Schedule rules can only create an item, notify someone, send an email, call a webhook or send the replies summary.");
    }
    if (isMail && !MAIL_ACTIONS.includes(a.type)) return fail(`${p}.type`, "A rule that starts with an email can create an item, add a subitem to it, notify someone or call a webhook.");
    switch (a.type) {
      case "set_column": {
        const col = column(`${p}.columnId`, a.columnId);
        // A reply's {variables} in a text, link or Date column are filled when the rule runs; only their names are checked now.
        if (col && isReply && col.type !== "people" && isRunValue(col, a.value) && a.value !== TODAY) {
          for (const problem of splitValues([col], { [col.id]: a.value }).problems) fail(`${p}.value`, problem);
          break;
        }
        // "today" on a Date column is filled in when the rule runs, in the team's time zone.
        if (col && !(col.type === "date" && a.value === TODAY)) value(`${p}.value`, col, a.value);
        break;
      }
      case "move_to_group":
        group(`${p}.groupId`, a.groupId);
        break;
      case "assign_person":
        column(`${p}.columnId`, a.columnId, ["people"]);
        if (a.person !== CREATOR) member(`${p}.person`, a.person);
        break;
      case "create_item":
        if (isMail) {
          if (a.boardId && a.boardId !== boardId) fail(`${p}.boardId`, "Create the item on this board: the mailbox is connected here.");
          if (a.copyValues) fail(`${p}.copyValues`, "There is no item to copy values from.");
          group(`${p}.groupId`, a.groupId);
          mailValues(`${p}.values`, itemCols, a.values ?? {});
          createdItem = true;
          break;
        }
        if (a.copyValues && isSchedule) fail(`${p}.copyValues`, "Schedule rules have no item to copy values from.");
        if (a.boardId && a.boardId !== boardId) {
          if (otherBoardGroup(p, a.boardId, a.groupId) && a.values) values(`${p}.values`, targetCols.filter((c) => c.boardId === a.boardId), a.values);
        } else {
          group(`${p}.groupId`, a.groupId);
          if (a.values) values(`${p}.values`, itemCols, a.values);
        }
        createdItem = true;
        break;
      case "create_subitem":
        if (isMail) {
          if (!createdItem) fail(`${p}.type`, "Add the subitem after a Create an item step: it goes on the item this rule creates.");
          mailValues(`${p}.values`, subCols, a.values ?? {});
          break;
        }
        if (a.values) values(`${p}.values`, subCols, a.values);
        break;
      case "post_comment":
        break;
      case "notify":
        if (isMail) {
          if (!createdItem) fail(`${p}.type`, "Notify needs a Create an item step before it, so the Inbox entry has an item to open.");
          // A People column is read from the item the rule created.
          if (!itemCols.some((c) => c.id === a.person && c.type === "people")) member(`${p}.person`, a.person);
          break;
        }
        if (isSchedule) {
          member(`${p}.person`, a.person);
          if (!createdItem) fail(`${p}.type`, "On a schedule, Notify needs a Create an item step before it, so the Inbox entry has an item to open.");
        } else if (!itemCols.some((c) => c.id === a.person && c.type === "people")) {
          member(`${p}.person`, a.person);
        }
        break;
      case "webhook": {
        const url = URL.parse(a.url);
        if (!a.url.startsWith("https://")) fail(`${p}.url`, "Webhooks must use https://");
        else if (url?.username || url?.password) fail(`${p}.url`, "Webhook URLs can't include a user name or password.");
        break;
      }
      case "send_email":
        if (a.to.includes("@")) {
          if (!isEmailAddress(a.to)) fail(`${p}.to`, "Enter a valid email address.");
        } else if (itemCols.some((c) => c.id === a.to && (c.type === "people" || c.type === "email"))) {
          // A column is read from the item, and a schedule has none.
          if (isSchedule) fail(`${p}.to`, "A schedule has no item: pick a person or type an address.");
        } else {
          member(`${p}.to`, a.to);
        }
        break;
      case "reply_summary":
        if (a.person !== CREATOR) member(`${p}.person`, a.person);
        break;
      case "move_to_board":
        if (a.boardId === boardId) fail(`${p}.boardId`, "That's this board. Use move_to_group to change the item's group.");
        else otherBoardGroup(p, a.boardId, a.groupId);
        break;
    }
  });

  if (isMail && !setsSenderEmail) fail("actions", "Put {sender.email} in an Email column, so the sender's emails land on the item.");
  const problems = Object.entries(fields);
  if (problems.length) throw invalid(`This rule can't be saved. ${problems.map(([path, message]) => `${path}: ${message}`).join(" ")}`, { fields });
}
