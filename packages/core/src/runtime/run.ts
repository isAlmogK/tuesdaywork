import { eq } from "drizzle-orm";
import { z } from "zod";
import { actions as defaultRegistry } from "../actions/index.ts";
import type { AiRuntime } from "../ai/client.ts";
import { QUEUED_EVENTS, queueAutomations, type QueueFn } from "../automations/queue.ts";
import { CALENDAR_EVENTS, queueCalendar } from "../calendar/queue.ts";
import type { GoogleRuntime } from "../calendar/types.ts";
import type { Db, Tx } from "../db/client.ts";
import type { Geocoder } from "../geo/geocoder.ts";
import { activity } from "../db/schema/work.ts";
import type { Mailer } from "../mail/mail.ts";
import { MAILBOX_EVENTS, queueMailbox } from "../mailbox/queue.ts";
import type { LookupRuntime } from "../lookup/types.ts";
import type { MailboxRuntime } from "../mailbox/types.ts";
import { loadAccess } from "../plans/access.ts";
import { planRefusal } from "../plans/lock.ts";
import type { PlansMode } from "../plans/plans.ts";
import { TuesdayError, invalid } from "./errors.ts";
import type { EventBus } from "./events.ts";
import { roleRank as rank } from "./roles.ts";
import { withAccount } from "./tenant.ts";
import type { FileStorage } from "../storage/storage.ts";
import type { ActionContext, ActionDef, Actor, ProgressUpdate, TuesdayEvent } from "./types.ts";

export { roleFromMemberRole } from "./roles.ts";

export interface RunDeps {
  db: Db; bus: EventBus; registry?: Record<string, ActionDef<any, any>>; ai?: AiRuntime; storage?: FileStorage;
  /** Sends automation emails. Absent: "Email isn't set up on this server". */
  mail?: Mailer;
  /** The web app's address, for links in emails ("Open in Tuesday"). */
  appUrl?: string;
  /** Google Calendar. Absent: the server has no Google sign-in set up. */
  google?: GoogleRuntime;
  /** Place search for Location columns. Absent: locations.search is unavailable. */
  geocoder?: Geocoder;
  /** Connected mailboxes (IMAP and SMTP). Absent: the server has no TUESDAY_SECRET_KEY, so email on items is off. */
  mailboxes?: MailboxRuntime;
  /** Sender lookups (Instantly, custom URLs). Absent: the server has no TUESDAY_SECRET_KEY, so lookups are off. */
  lookups?: LookupRuntime;
  /** Signs unsubscribe links in notification emails (the web passes BETTER_AUTH_SECRET). Absent: notification emails are skipped. */
  unsubscribeSecret?: string;
  /** Queues automation jobs for this action's events. Tests replace it; everyone else uses the default. */
  queueAutomations?: QueueFn;
  /** TUESDAY_PLANS. cloud: a team whose trial or plan has ended is refused (src/plans/lock.ts). Absent: off. */
  plans?: PlansMode;
}
export interface ActionCall { name: string; input: unknown; accountId: string; actor: Actor }
export interface RunOptions {
  /** Progress from long actions (import.run). MCP passes its progress notifier here. */
  onProgress?: (update: ProgressUpdate) => Promise<void>;
  /** Called once the change has committed, with how many jobs (automations and calendar syncs) it queued, when any. */
  onJobsQueued?: (count: number) => void;
}

export async function runAction(deps: RunDeps, call: ActionCall, opts: RunOptions = {}): Promise<unknown> {
  const registry = deps.registry ?? (defaultRegistry as Record<string, ActionDef<any, any>>);
  // hasOwn, so inherited keys such as "constructor" are unknown actions.
  const action = Object.hasOwn(registry, call.name) ? registry[call.name] : undefined;
  if (!action) throw new TuesdayError("not_found", `Unknown action: ${call.name}`);
  if (action.uiOnly !== undefined && call.actor.via !== "ui" && !action.alsoVia?.includes(call.actor.via)) {
    throw new TuesdayError("forbidden", action.uiOnly);
  }
  if (rank[call.actor.role] < rank[action.role]) {
    throw new TuesdayError("forbidden", `${call.name} needs the ${action.role} role`);
  }
  // Before the input is parsed, so a locked team hears about its plan rather than its input. plan.get always works.
  if (deps.plans === "cloud" && call.name !== "plan.get") {
    const access = await withAccount(deps.db, call.accountId, (tx) => loadAccess(tx, call.accountId, new Date()), { userId: call.actor.userId });
    const refused = planRefusal(access, action.kind, deps.appUrl);
    if (refused) throw refused;
  }
  const parsed = action.input.safeParse(call.input);
  if (!parsed.success) throw invalid(`Invalid input for ${call.name}`, z.treeifyError(parsed.error));

  const events: TuesdayEvent[] = [];
  let queued = 0;
  const result = await withAccount(deps.db, call.accountId, async (tx) => {
    const ctx: ActionContext = {
      accountId: call.accountId,
      actor: call.actor,
      tx,
      ai: deps.ai,
      storage: deps.storage,
      mail: deps.mail,
      google: deps.google,
      geocoder: deps.geocoder,
      mailboxes: deps.mailboxes,
      lookups: deps.lookups,
      plans: deps.plans,
      appUrl: deps.appUrl,
      // The outer call checked the plan: nested calls don't again.
      call: (name, input) => runAction({ ...deps, plans: "off" }, { name, input, accountId: call.accountId, actor: call.actor }, opts),
      progress: async (update) => {
        try {
          await opts.onProgress?.(update);
        } catch {
          // The client may have gone away; the action carries on.
        }
      },
      own: (table) => eq(table.accountId, call.accountId),
      emit: (type, payload) => events.push({ type, accountId: call.accountId, actor: call.actor, payload }),
      log: async (entry) => {
        const [row] = await tx.insert(activity).values({
          accountId: call.accountId,
          actorId: call.actor.userId,
          via: call.actor.via,
          automationId: call.actor.automationId ?? null,
          action: entry.action,
          targetType: entry.targetType,
          targetId: entry.targetId,
          before: entry.before ?? null,
          after: entry.after ?? null,
        }).returning({ id: activity.id });
        return row!.id;
      },
    };
    const output = action.output.parse(await action.run(ctx, parsed.data));
    queued = await queueInSavepoint(tx, call.accountId, events, QUEUED_EVENTS, deps.queueAutomations ?? queueAutomations, "automations")
      + await queueInSavepoint(tx, call.accountId, events, CALENDAR_EVENTS, queueCalendar, "calendar syncs")
      + await queueInSavepoint(tx, call.accountId, events, MAILBOX_EVENTS, queueMailbox, "mailbox jobs");
    return output;
  }, { userId: call.actor.userId });
  if (queued > 0) opts.onJobsQueued?.(queued);
  for (const event of events) await deps.bus.emit(event);
  return result;
}

/**
 * Automation and calendar failures never block the change that triggered them: queueing runs in a savepoint and only
 * logs errors. Returns how many jobs were queued (0 when queueing failed).
 */
async function queueInSavepoint(tx: Tx, accountId: string, events: TuesdayEvent[], types: string[], queue: QueueFn, what: string): Promise<number> {
  const relevant = events.filter((e) => types.includes(e.type));
  if (relevant.length === 0) return 0;
  try {
    return await tx.transaction((savepoint) => queue(savepoint, accountId, relevant));
  } catch (err) {
    console.error(`[tuesday] queueing ${what} failed; the change itself was saved`, err);
    return 0;
  }
}
