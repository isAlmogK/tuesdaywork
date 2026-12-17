import { and, asc, eq, inArray, isNull, notInArray, or } from "drizzle-orm";
import { decryptSecret } from "../ai/crypto.ts";
import { ownTx } from "../automations/own.ts";
import type { MailboxJobPayload } from "../db/schema/automations.ts";
import { emailMessages, mailboxBoards, type MailboxRow, mailboxes } from "../db/schema/mail.ts";
import { boards } from "../db/schema/work.ts";
import { mailStartsRules } from "../plans/lock.ts";
import type { RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import { type AddressBook, loadAddressBook, mailboxBoardIds, matchEnvelope, normalizeAddress, type Owner } from "./match.ts";
import { enqueueLabel, runLabel } from "./label.ts";
import { enqueueBackfill } from "./queue.ts";
import { failQueuedEmail, runSend } from "./send.ts";
import { attachKept, markNeedsAttention, storeMessage, tellMyWork } from "./store.ts";
import { type MailboxRuntime, MailboxRefused, type MailEnvelope, type MailFull, type MailReader } from "./types.ts";
import { loadUnknownRules, queueUnknownSender, unknownSender } from "./unknown.ts";

/** A check reads at most this many messages. */
export const SYNC_BATCH = 200;
/** A history pull takes at most this many messages an address, newest first. */
export const BACKFILL_PER_ADDRESS = 100;
/** A run stops taking new work after this long, well inside the job's two-minute lock. */
export const BUDGET_MS = 20_000;
/** Asking Google whether a message is a reply reads at most this many messages of its thread. */
export const THREAD_LOOKUP = 20;
/** A reply kept without an item brings at most this many of the mailbox's own earlier messages, the newest. */
export const KEPT_OWN_MESSAGES = 5;
export const BOARD_GONE = "Its board was deleted. Choose a board in Settings → Email.";

/** Google couldn't be reached (network, timeout, a 5xx): not the mailbox's fault, and worth another try. */
class GoogleTrouble extends Error {}
async function google<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof MailboxRefused) throw err;
    throw new GoogleTrouble(err instanceof Error ? err.message : String(err));
  }
}

/**
 * The mailbox with the addresses of every board it works with, or null when there is nothing to do: it is gone, paused,
 * needs attention or has no board yet. Boards are soft-deleted, so the foreign keys never clear: a mailbox whose board
 * for new people is gone is paused here, and another deleted board is dropped from its boards.
 */
export async function loadActiveMailbox(deps: RunDeps, accountId: string, mailboxId: string): Promise<{ box: MailboxRow; book: AddressBook; boardIds: string[] } | null> {
  return withAccount(deps.db, accountId, async (tx) => {
    const ctx = ownTx(tx, accountId);
    const [box] = await tx.select().from(mailboxes).where(and(ctx.own(mailboxes), eq(mailboxes.id, mailboxId)));
    if (!box || box.status !== "active") return null;
    // Connected with no board: nothing to read until an admin gives it one. Its cursor stays where it is.
    if (!box.boardId && (await mailboxBoardIds(ctx, box.id)).length === 0) return null;
    const [board] = box.boardId
      ? await tx.select({ id: boards.id }).from(boards).where(and(ctx.own(boards), eq(boards.id, box.boardId), isNull(boards.deletedAt)))
      : [];
    if (!board) {
      await tx.update(mailboxes).set({ status: "paused", lastError: BOARD_GONE }).where(and(ctx.own(mailboxes), eq(mailboxes.id, box.id)));
      return null;
    }
    const live = await mailboxBoardIds(ctx, box.id);
    await tx.delete(mailboxBoards).where(and(ctx.own(mailboxBoards), eq(mailboxBoards.mailboxId, box.id),
      live.length > 0 ? notInArray(mailboxBoards.boardId, live) : undefined));
    // The board for new people is always one of the mailbox's boards.
    const boardIds = live.includes(board.id) ? live : [board.id, ...live];
    return { box, book: await loadAddressBook(ctx, boardIds, board.id), boardIds };
  });
}

export interface Known {
  /** Message-ID → the stored row's thread key and owner (itemId null: a message kept without an item). */
  messages: Map<string, { itemId: string | null; contactItemId: string | null; threadKey: string }>;
  /** Thread key → the item of the thread's first stored message that is on an item; itemId null for a thread kept without one. */
  threads: Map<string, { itemId: string | null; contactItemId: string | null }>;
}

/** Whether any of the texts holds the mailbox's warm-up tag, ignoring case. An empty tag matches nothing. */
export function hasWarmupTag(tag: string, ...texts: string[]): boolean {
  const wanted = tag.trim().toLowerCase();
  return wanted !== "" && texts.some((t) => t.toLowerCase().includes(wanted));
}

/** What this mailbox already stores for these envelopes: the same messages, and other messages of their threads. */
export async function known(deps: RunDeps, accountId: string, mailboxId: string, envelopes: MailEnvelope[]): Promise<Known> {
  const out: Known = { messages: new Map(), threads: new Map() };
  if (envelopes.length === 0) return out;
  const rows = await withAccount(deps.db, accountId, (tx) => tx
    .select({ threadKey: emailMessages.threadKey, messageId: emailMessages.messageId, itemId: emailMessages.itemId, contactItemId: emailMessages.contactItemId })
    .from(emailMessages)
    .where(and(ownTx(tx, accountId).own(emailMessages), eq(emailMessages.mailboxId, mailboxId), or(
      inArray(emailMessages.threadKey, envelopes.map((e) => e.threadId)), inArray(emailMessages.messageId, envelopes.map((e) => e.messageId)),
    )))
    .orderBy(asc(emailMessages.sentAt)));
  for (const r of rows) {
    out.messages.set(r.messageId, r);
    // A thread on an item wins over the same thread kept without one.
    if (!out.threads.get(r.threadKey)?.itemId) out.threads.set(r.threadKey, { itemId: r.itemId, contactItemId: r.contactItemId });
  }
  return out;
}

async function refused(deps: RunDeps, accountId: string, box: MailboxRow, err: MailboxRefused): Promise<void> {
  const notified = await withAccount(deps.db, accountId, (tx) => markNeedsAttention(ownTx(tx, accountId), box, err.reason));
  await tellMyWork(deps.bus, accountId, notified);
}

const credentials = (box: MailboxRow, rt: MailboxRuntime) => ({ address: box.address, password: decryptSecret(box.secret, rt.secret) });

/**
 * What to keep of a message no item owns: the message and the mailbox's earlier messages to bring with it, null for
 * nothing, or "unreadable". candidate: a sender that may be kept (not a bounce or one of the team's mailboxes), or the
 * mailbox's own message in a kept thread. inKeptThread skips asking Google: the thread is already a conversation.
 */
async function keepWithoutItem(reader: MailReader, box: MailboxRow, env: MailEnvelope, candidate: boolean, inKeptThread: boolean):
  Promise<{ mail: MailFull; own: MailFull[] } | null | "unreadable"> {
  if (!candidate || hasWarmupTag(box.warmupTag, env.subject)) return null;
  let earlier: MailEnvelope[] = [];
  if (!inKeptThread) {
    // A reply is a message whose thread holds an older message from the mailbox: Google says so, not the headers.
    earlier = (await google(() => reader.thread(env.threadId, THREAD_LOOKUP))).filter((e) =>
      e.uid < env.uid && e.messageId !== env.messageId && normalizeAddress(e.from?.address ?? "") === box.address && !hasWarmupTag(box.warmupTag, e.subject));
    if (earlier.length === 0) return null;
  }
  const mail = await google(() => reader.fetch(env.uid));
  if (!mail) return "unreadable";
  if (hasWarmupTag(box.warmupTag, mail.text)) return null;
  const own: MailFull[] = [];
  for (const e of earlier.slice(-KEPT_OWN_MESSAGES)) {
    const m = await google(() => reader.fetch(e.uid));
    if (m && !hasWarmupTag(box.warmupTag, m.text)) own.push(m);
  }
  return { mail, own };
}

/**
 * Reads the messages after the cursor and stores the ones that belong to an item of the mailbox's boards. A reply from
 * someone on no board, to mail the mailbox sent, is kept without an item, with up to five of the mailbox's own earlier
 * messages of its thread; later mail of a kept thread is kept too. Kept mail is quiet.
 */
async function runSync(deps: RunDeps, rt: MailboxRuntime, accountId: string, mailboxId: string, now: Date): Promise<void> {
  const loaded = await loadActiveMailbox(deps, accountId, mailboxId);
  if (!loaded) return;
  const { box, book } = loaded;
  const started = Date.now();
  const save = (set: Partial<typeof mailboxes.$inferInsert>) => withAccount(deps.db, accountId, (tx) =>
    tx.update(mailboxes).set(set).where(and(ownTx(tx, accountId).own(mailboxes), eq(mailboxes.id, box.id))));
  let reader: MailReader | undefined;
  try {
    reader = await google(() => rt.api.open(credentials(box, rt)));
    const open = reader;
    const state = await google(() => open.state());
    if (!box.cursor || box.cursor.uidValidity !== state.uidValidity) {
      // Google rebuilt the folder, so every stored UID is void: start at the newest message and pull history again.
      await withAccount(deps.db, accountId, async (tx) => {
        await tx.update(mailboxes).set({ cursor: { uidValidity: state.uidValidity, lastUid: state.uidNext - 1 }, lastSyncedAt: now, lastError: null })
          .where(and(ownTx(tx, accountId).own(mailboxes), eq(mailboxes.id, box.id)));
        await enqueueBackfill(tx, accountId, box.id, [...book.keys()]);
      });
      return;
    }
    const envelopes = await google(() => open.list(box.cursor!.lastUid, SYNC_BATCH));
    const seen = await known(deps, accountId, box.id, envelopes);
    // loadActiveMailbox only returns a mailbox whose board is live, so boardId is set.
    const boardId = box.boardId!;
    const unknown = await withAccount(deps.db, accountId, (tx) => loadUnknownRules(ownTx(tx, accountId), boardId));
    let lastUid = box.cursor.lastUid;
    let skipped: string | null = null;
    for (const env of envelopes) {
      if (Date.now() - started > BUDGET_MS) break;
      const stored = seen.messages.get(env.messageId);
      if (stored) {
        // Google's own copy of a message sent from Tuesday. A new thread now takes Google's thread id, so the
        // lead's reply (which carries that id) lands in it.
        if (stored.threadKey.startsWith("local:")) {
          await withAccount(deps.db, accountId, (tx) => tx.update(emailMessages).set({ threadKey: env.threadId })
            .where(and(ownTx(tx, accountId).own(emailMessages), eq(emailMessages.mailboxId, box.id), eq(emailMessages.threadKey, stored.threadKey))));
          if (!seen.threads.get(env.threadId)?.itemId) seen.threads.set(env.threadId, { itemId: stored.itemId, contactItemId: stored.contactItemId });
        }
        lastUid = env.uid;
        continue;
      }
      const match = matchEnvelope(env, box.address, book);
      const thread = seen.threads.get(env.threadId);
      // The thread decides the item; the address decides the contact.
      const owner: Owner | null = thread?.itemId
        ? { itemId: thread.itemId, contactItemId: match.owner?.itemId === thread.itemId ? match.owner.contactItemId : null }
        : match.owner;
      if (!owner) {
        // Nobody on the boards: kept without an item when it answers mail the mailbox sent. The board's email rules decide,
        // as before, whether the sender becomes an item.
        const sender = match.direction === "in" ? unknownSender(env, unknown) : null;
        const kept = await keepWithoutItem(open, box, env, sender !== null || (thread !== undefined && match.direction === "out"), thread !== undefined);
        if (kept === "unreadable") skipped = `Couldn't read "${env.subject || "(no subject)"}" from ${match.other || "an unknown sender"}. It was skipped.`;
        const keep = kept === "unreadable" ? null : kept;
        // A kept reply starts the rules from its label job, which knows how the AI read it.
        const rules = sender !== null && unknown.ruleIds.length > 0 && !keep;
        if (keep || rules) {
          // The messages, the jobs and the cursor move together: a check that stops here neither loses the message nor queues it twice.
          await withAccount(deps.db, accountId, async (tx) => {
            const ctx = ownTx(tx, accountId);
            if (keep) {
              for (const mail of [...keep.own, keep.mail]) {
                const direction = normalizeAddress(mail.from?.address ?? "") === box.address ? "out" : "in";
                const stored = await storeMessage(ctx, deps.storage, { mailbox: box, mail, direction, owner: null, boardId, other: match.other, quiet: true });
                if (stored && direction === "in") await enqueueLabel(tx, accountId, stored.id);
              }
            }
            // Mail that arrived while the team's plan had ended starts no rules (src/plans/lock.ts).
            if (sender && rules && await mailStartsRules(tx, accountId, new Date(env.date), deps.plans)) {
              await queueUnknownSender(tx, accountId, unknown.ruleIds, {
                boardId, mailboxId: box.id, mailbox: box.address, messageId: env.messageId, threadId: env.threadId, uid: env.uid,
                from: sender, subject: env.subject, date: env.date,
              });
            }
            await tx.update(mailboxes).set({ cursor: { uidValidity: state.uidValidity, lastUid: env.uid } })
              .where(and(ctx.own(mailboxes), eq(mailboxes.id, box.id)));
          });
        }
        if (keep && !thread) seen.threads.set(env.threadId, { itemId: null, contactItemId: null });
        lastUid = env.uid;
        continue;
      }
      const mail = await google(() => open.fetch(env.uid));
      if (!mail) {
        skipped = `Couldn't read "${env.subject || "(no subject)"}" from ${match.other || "an unknown sender"}. It was skipped.`;
        lastUid = env.uid;
        continue;
      }
      // One message, one transaction: a run that dies half-way keeps what it stored and where it stopped. A received
      // message gets its label job here; the job writes its Inbox entry.
      await withAccount(deps.db, accountId, async (tx) => {
        const ctx = ownTx(tx, accountId);
        const out = await storeMessage(ctx, deps.storage, { mailbox: box, mail, direction: match.direction, owner, boardId, other: match.other, quiet: false });
        if (out && match.direction === "in") await enqueueLabel(tx, accountId, out.id);
        await tx.update(mailboxes).set({ cursor: { uidValidity: state.uidValidity, lastUid: env.uid } }).where(and(ctx.own(mailboxes), eq(mailboxes.id, box.id)));
      });
      seen.threads.set(env.threadId, owner);
      lastUid = env.uid;
    }
    await save({ cursor: { uidValidity: state.uidValidity, lastUid }, lastSyncedAt: now, lastError: skipped });
  } catch (err) {
    if (err instanceof MailboxRefused) return refused(deps, accountId, box, err);
    if (!(err instanceof GoogleTrouble)) throw err;
    // Keep the cursor, say so in Settings → Email, and let the next minute's check try again.
    await save({ lastSyncedAt: now, lastError: `Couldn't reach Google: ${err.message}` });
  } finally {
    await reader?.close().catch(() => {});
  }
}

/**
 * Stores the newest messages from or to each address. History is quiet: no activity and no Inbox rows for mail the
 * check already passed. Mail the check has not reached yet is new, so it is stored the way the check would store it, with
 * its label job.
 */
async function runBackfill(deps: RunDeps, rt: MailboxRuntime, accountId: string, payload: Extract<MailboxJobPayload, { mailbox: "backfill" }>): Promise<void> {
  const loaded = await loadActiveMailbox(deps, accountId, payload.mailboxId);
  if (!loaded) return;
  const { box, book } = loaded;
  const started = Date.now();
  const left = [...payload.addresses];
  let reader: MailReader | undefined;
  try {
    reader = await rt.api.open(credentials(box, rt));
    while (left.length > 0) {
      const address = left[0]!;
      const owner = book.get(address);
      let outOfTime = Date.now() - started > BUDGET_MS;
      // An address that left the board since the job was queued has nothing to pull.
      if (owner && !outOfTime) {
        // Replies kept without an item join the item that now has the address, before Google is asked for history.
        await withAccount(deps.db, accountId, (tx) => attachKept(ownTx(tx, accountId), box.id, address, owner));
        const envelopes = (await reader.search(address, BACKFILL_PER_ADDRESS)).reverse();
        const seen = await known(deps, accountId, box.id, envelopes);
        for (const env of envelopes) {
          if (Date.now() - started > BUDGET_MS) {
            outOfTime = true;
            break;
          }
          if (seen.messages.has(env.messageId)) continue;
          const mail = await reader.fetch(env.uid);
          if (!mail) continue;
          const direction = matchEnvelope(env, box.address, book).direction;
          const quiet = !box.cursor || env.uid <= box.cursor.lastUid;
          await withAccount(deps.db, accountId, async (tx) => {
            const out = await storeMessage(ownTx(tx, accountId), deps.storage, { mailbox: box, mail, direction, owner, boardId: owner.boardId, other: address, quiet });
            // New mail gets its label job, as the check would give it; history gets none.
            if (out && direction === "in" && !quiet) await enqueueLabel(tx, accountId, out.id);
          });
        }
      }
      if (outOfTime) break;
      left.shift();
    }
  } catch (err) {
    if (err instanceof MailboxRefused) return refused(deps, accountId, box, err);
    throw err;
  } finally {
    await reader?.close().catch(() => {});
  }
  // Out of time: the rest (and the address it stopped in, whose stored messages are skipped next time) go to a new job.
  if (left.length > 0) await withAccount(deps.db, accountId, (tx) => enqueueBackfill(tx, accountId, box.id, left));
}

export async function runMailboxJob(deps: RunDeps, job: { id: string; accountId: string; payload: MailboxJobPayload }, now: Date): Promise<void> {
  const rt = deps.mailboxes;
  const payload = job.payload;
  // Labelling reads only the stored message: it needs no mailbox runtime.
  if (payload.mailbox === "label") return runLabel(deps, job.accountId, payload.messageId, now);
  if (!rt) {
    // No secret key on this server: nothing can be read or sent. A queued email says so instead of waiting forever.
    if (payload.mailbox === "send") {
      await withAccount(deps.db, job.accountId, (tx) => failQueuedEmail(tx, job.accountId, payload.messageId, "Email needs TUESDAY_SECRET_KEY on the server."));
    }
    return;
  }
  if (payload.mailbox === "sync") return runSync(deps, rt, job.accountId, payload.mailboxId, now);
  if (payload.mailbox === "backfill") return runBackfill(deps, rt, job.accountId, payload);
  return runSend(deps, rt, job.accountId, payload.messageId, now);
}
