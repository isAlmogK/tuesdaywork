import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret } from "../ai/crypto.ts";
import { type JobPayload, jobs } from "../db/schema/automations.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { loadAddressBook, mailboxBoardIds, normalizeAddress } from "../mailbox/match.ts";
import { MailboxRefused, type MailReader } from "../mailbox/types.ts";
import { queueUnknownSender, unknownSender, type UnknownSenderEvent } from "../mailbox/unknown.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound, TuesdayError, unavailable } from "../runtime/errors.ts";
import { assertCanEdit, loadAutomation } from "./automations.ts";
import { itemsCreate } from "./items.ts";
import { NO_MAIL_KEY } from "./mailboxes.ts";

const Id = z.uuid();
const NOT_MADE = { created: false, itemId: null, name: null };

export const automationsCreateSenderItem = defineAction({
  name: "automations.createSenderItem",
  description: "Used by email rules when they run: creates the item for a sender, unless that address is already on the board or on another board the mailbox works with.",
  input: z.object({
    jobId: Id, boardId: Id, groupId: Id, name: z.string().min(1).max(500), values: z.record(z.string(), z.unknown()).optional(), address: z.email().max(254),
  }),
  output: z.object({ created: z.boolean(), itemId: z.string().nullable(), name: z.string().nullable() }),
  kind: "write",
  role: "member",
  uiOnly: "Email rules create these items when they run.",
  alsoVia: ["automation"],
  async run(ctx, input) {
    // uiOnly lets the web app through too; only a running rule may call this.
    if (ctx.actor.via !== "automation") throw new TuesdayError("forbidden", "Email rules create these items when they run.");
    const address = normalizeAddress(input.address);
    // One sender at a time per board: two messages from a new sender, run by two workers, must not both create.
    await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${ctx.accountId}:${input.boardId}:${address}`}, 0))`);
    const [mine] = await ctx.tx.select({ payload: jobs.payload }).from(jobs).where(and(ctx.own(jobs), eq(jobs.id, input.jobId)));
    // Another team's job (or one that's gone) is not found: without its row, nothing would stop a second item.
    if (!mine) throw notFound("Job");
    const own = mine.payload as JobPayload;
    // This job already made its item (the worker stopped before saving the step): hand it back instead of making another.
    if (own.createdItemId) return { created: true, itemId: own.createdItemId, name: own.createdItemName ?? input.name };
    // On the board, or on another board of the mailbox the email came to: not a new sender.
    const mailboxId = own.event.payload.mailboxId;
    const boardIds = typeof mailboxId === "string" ? [input.boardId, ...await mailboxBoardIds(ctx, mailboxId)] : [input.boardId];
    if ((await loadAddressBook(ctx, boardIds, input.boardId)).has(address)) return NOT_MADE;
    // The address reaches the board with the subitem, a later step. Until then the other job's row says its item exists.
    const [other] = await ctx.tx.select({ id: jobs.id }).from(jobs).where(and(
      ctx.own(jobs), eq(jobs.kind, "automation"), ne(jobs.id, input.jobId), inArray(jobs.status, ["queued", "running"]),
      sql`${jobs.payload}->>'createdItemId' is not null`,
      sql`${jobs.payload}->'event'->'payload'->>'boardId' = ${input.boardId}`,
      sql`${jobs.payload}->'event'->'payload'->'from'->>'address' = ${address}`,
    )).limit(1);
    if (other) return NOT_MADE;
    const item = await itemsCreate.run(ctx, { boardId: input.boardId, groupId: input.groupId, name: input.name, values: input.values });
    await ctx.tx.update(jobs).set({ payload: sql`${jobs.payload} || ${JSON.stringify({ createdItemId: item.id, createdItemName: item.name })}::jsonb` })
      .where(and(ctx.own(jobs), eq(jobs.id, input.jobId)));
    return { created: true, itemId: item.id, name: item.name };
  },
});

export const CHECK_MAIL_DAYS = 30;
export const CHECK_MAIL_LIMIT = 500;

export const automationsCheckMail = defineAction({
  name: "automations.checkMail",
  description: "For an email rule (trigger email_from_unknown): read the last 30 days of each mailbox connected to the rule's board (at most 500 messages a mailbox) and queue the rule for every sender who is not on the board or another board that mailbox works with, from their newest message. A message the rule already ran for is not queued again. Returns how many runs were queued. Only the rule's creator or an admin can do this.",
  input: z.object({ automationId: Id }),
  output: z.object({ queued: z.number(), senders: z.number(), mailboxes: z.number() }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const rule = await loadAutomation(ctx, input.automationId);
    assertCanEdit(ctx, rule);
    if (rule.trigger.type !== "email_from_unknown") throw invalid("Only rules that start with an email can check past mail.");
    if (!rule.enabled) throw invalid("Turn the rule on first.");
    const rt = ctx.mailboxes;
    if (!rt) throw unavailable(NO_MAIL_KEY);
    const all = await ctx.tx.select().from(mailboxes).where(ctx.own(mailboxes));
    const boxes = all.filter((b) => b.boardId === rule.boardId && b.status === "active");
    if (boxes.length === 0) throw invalid("Connect a mailbox to this board in Settings → Email");
    const ownAddresses = new Set(all.map((b) => normalizeAddress(b.address)));
    const since = new Date(Date.now() - CHECK_MAIL_DAYS * 86_400_000);
    // The newest message of each sender who is not on the board: one run a sender.
    const newest = new Map<string, UnknownSenderEvent>();
    for (const box of boxes) {
      // Someone on any board this mailbox works with is not unknown.
      const book = await loadAddressBook(ctx, [rule.boardId, ...await mailboxBoardIds(ctx, box.id)], rule.boardId);
      let reader: MailReader | undefined;
      try {
        reader = await rt.api.open({ address: box.address, password: decryptSecret(box.secret, rt.secret) });
        for (const env of await reader.recent(since, CHECK_MAIL_LIMIT)) {
          const sender = unknownSender(env, { ownAddresses });
          if (!sender || book.has(sender.address) || newest.has(sender.address)) continue;
          newest.set(sender.address, {
            boardId: rule.boardId, mailboxId: box.id, mailbox: box.address, messageId: env.messageId, threadId: env.threadId, uid: env.uid,
            from: sender, subject: env.subject, date: env.date,
          });
        }
      } catch (err) {
        if (err instanceof MailboxRefused) throw invalid(`${box.address}: ${err.reason}`);
        throw unavailable("Couldn't reach Google. Try again in a minute.");
      } finally {
        await reader?.close().catch(() => {});
      }
    }
    let queued = 0;
    for (const event of newest.values()) queued += await queueUnknownSender(ctx.tx, ctx.accountId, [rule.id], event);
    // The action inserted the jobs itself: report them, so the caller's kick runs them now.
    if (queued > 0) ctx.emit("mailbox.queued", { jobs: queued });
    return { queued, senders: newest.size, mailboxes: boxes.length };
  },
});
