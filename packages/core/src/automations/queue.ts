import { and, eq } from "drizzle-orm";
import { MAX_CHAIN_DEPTH, type Trigger } from "../automation-text.ts";
import type { Tx } from "../db/client.ts";
import { automationRuns, automations, type JobPayload, jobs } from "../db/schema/automations.ts";
import type { TuesdayEvent } from "../runtime/types.ts";
import { ownTx } from "./own.ts";

/** Event type → the trigger it can fire. */
const TRIGGER_FOR: Record<string, Trigger["type"]> = {
  "item.created": "item_created",
  "item.updated": "column_changed",
  "item.moved": "moved_to_group",
  "item.subitems_done": "subitems_done",
  "comment.created": "comment_added",
  "item.moved_to_board": "moved_to_board",
};
export const QUEUED_EVENTS = Object.keys(TRIGGER_FOR);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The job's idempotency key when this rule's trigger matches the event, or null when it doesn't. */
export function matchEvent(trigger: Trigger, event: Pick<TuesdayEvent, "type" | "payload">, ruleId: string): string | null {
  const p = event.payload;
  // Rules act on a board's items; subitem events never match (subitems_done is emitted for the parent).
  if (p.parentId) return null;
  const itemId = String(p.itemId);
  switch (trigger.type) {
    case "item_created":
      if (event.type !== "item.created") return null;
      // A form rule fires only for items that form made (the event carries the form actor's formId).
      if (trigger.formId && p.formId !== trigger.formId) return null;
      return `${ruleId}:created:${itemId}`;
    case "column_changed": {
      if (event.type !== "item.updated") return null;
      const change = (p.changes as Record<string, { from: unknown; to: unknown }> | undefined)?.[trigger.columnId];
      if (!change || (trigger.to !== undefined && !same(change.to, trigger.to))) return null;
      return `${ruleId}:${itemId}:${String(p.activityId)}`;
    }
    case "moved_to_group":
      return event.type === "item.moved" && p.toGroupId === trigger.groupId && p.fromGroupId !== p.toGroupId
        ? `${ruleId}:${itemId}:${String(p.activityId)}` : null;
    case "subitems_done":
      return event.type === "item.subitems_done" ? `${ruleId}:${itemId}:${String(p.activityId)}` : null;
    case "comment_added":
      return event.type === "comment.created" ? `${ruleId}:${itemId}:${String(p.commentId)}` : null;
    case "moved_to_board":
      if (event.type !== "item.moved_to_board") return null;
      if (trigger.fromBoardId && p.fromBoardId !== trigger.fromBoardId) return null;
      return `${ruleId}:${itemId}:${String(p.activityId)}`;
    default:
      return null;
  }
}

export type QueueFn = (tx: Tx, accountId: string, events: TuesdayEvent[]) => Promise<number>;

/**
 * Queues one job per enabled rule on the event's board whose trigger matches. Runs inside the change's transaction
 * (runAction calls it in a savepoint), so a job exists exactly when the change commits.
 */
export const queueAutomations: QueueFn = async (tx, accountId, events) => {
  const { own } = ownTx(tx, accountId);
  const rulesByBoard = new Map<string, (typeof automations.$inferSelect)[]>();
  let queued = 0;
  for (const event of events) {
    const boardId = event.payload.boardId;
    if (!TRIGGER_FOR[event.type] || typeof boardId !== "string") continue;
    let rules = rulesByBoard.get(boardId);
    if (!rules) {
      rules = await tx.select().from(automations).where(and(own(automations), eq(automations.boardId, boardId), eq(automations.enabled, true)));
      rulesByBoard.set(boardId, rules);
    }
    const depth = (event.actor.depth ?? 0) + 1;
    for (const rule of rules) {
      const key = matchEvent(rule.trigger, event, rule.id);
      if (!key) continue;
      const itemId = String(event.payload.itemId);
      const recorded = { type: event.type, payload: event.payload };
      if (depth > MAX_CHAIN_DEPTH) {
        await tx.insert(automationRuns).values({ accountId, automationId: rule.id, itemId, event: recorded, status: "skipped", reason: "chain_limit", depth });
        continue;
      }
      const payload: JobPayload = { automationId: rule.id, itemId, event: recorded, depth, steps: [] };
      const inserted = await tx.insert(jobs).values({ accountId, kind: "automation", payload, idempotencyKey: key })
        .onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] }).returning({ id: jobs.id });
      queued += inserted.length;
    }
  }
  return queued;
};
