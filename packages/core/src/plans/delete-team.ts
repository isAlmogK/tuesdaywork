import { and, asc, eq, inArray, isNotNull, lt, ne, notExists, or, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { invitation, member, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, organization, session, user } from "../db/schema/auth.ts";
import { automations } from "../db/schema/automations.ts";
import { docs, files, folders, importJobs, removedFiles } from "../db/schema/docs.ts";
import { forms } from "../db/schema/forms.ts";
import { boards, items } from "../db/schema/work.ts";
import { conflict, notFound, unavailable } from "../runtime/errors.ts";
import { type FileStorage, importKey } from "../storage/storage.ts";

// Owner connection throughout: these run for the hourly job and for Settings, across row-level security. Never log
// file names or contents; keys are random ids.

const BATCH = 100;
const DAY_MS = 86_400_000;

/** Deleted files (and files of deleted items, boards, docs and folders) keep their bytes this long, for undo. */
export const PURGE_AFTER_DAYS = 30;

interface Deps { db: Db; storage?: FileStorage }

/** Every stored key of a team: its files, and its uploaded imports (a cleared import's key is already gone, harmlessly). */
async function teamKeys(db: Db | Tx, accountId: string, after: string, limit: number): Promise<{ id: string; key: string }[]> {
  const res = await db.execute<{ id: string; key: string }>(sql`
    select id, key from (
      select ${files.id}::text as id, ${files.storageKey} as key from ${files} where ${files.accountId} = ${accountId}
      union all
      select ${importJobs.id}::text, 'imports/' || lower(${importJobs.id}::text) from ${importJobs}
        where ${importJobs.accountId} = ${accountId} and ${importJobs.source} = 'file'
    ) k where id > ${after} order by id limit ${limit}`);
  return res.rows;
}

/**
 * Deletes a team for good: its stored bytes, then every row, then the organization. Throws not_found for a team that
 * isn't there (a second call), and unavailable when it has files but no storage is set up.
 *
 * Bytes go first, outside the transaction: rows are the only record of which keys belong to the team, so deleting rows
 * first and then failing on storage would leave bytes nobody can find. A storage failure throws before any row is
 * deleted, and deleting a missing key is not an error, so the whole thing can simply be run again.
 */
export async function deleteTeam(deps: Deps, accountId: string): Promise<{ files: number }> {
  const { db, storage } = deps;
  const [org] = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, accountId));
  if (!org) throw notFound("Team");

  const done = new Set<string>();
  for (let after = ""; ;) {
    const batch = await teamKeys(db, accountId, after, BATCH);
    if (batch.length === 0) break;
    if (!storage) throw unavailable("File storage isn't set up on this server, so the team's files can't be deleted");
    await Promise.all(batch.map((k) => storage.delete(k.key)));
    for (const k of batch) done.add(k.key);
    after = batch[batch.length - 1]!.id;
  }

  return db.transaction(async (tx) => {
    const [locked] = await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, accountId)).for("update");
    if (!locked) throw notFound("Team");
    // Anything uploaded while the bytes above were going: delete it too, still before its row.
    let fileCount = 0;
    for (let after = ""; ;) {
      const batch = await teamKeys(tx, accountId, after, BATCH);
      if (batch.length === 0) break;
      const late = batch.filter((k) => !done.has(k.key));
      if (late.length && !storage) throw unavailable("File storage isn't set up on this server, so the team's files can't be deleted");
      await Promise.all(late.map((k) => storage!.delete(k.key)));
      fileCount += batch.filter((k) => !k.key.startsWith("imports/")).length;
      after = batch[batch.length - 1]!.id;
    }

    // Rows that don't cascade from organization: Better Auth's OAuth rows name the team in reference_id, and a
    // session's active team is a plain column.
    const consents = await tx.delete(oauthConsent).where(eq(oauthConsent.referenceId, accountId))
      .returning({ clientId: oauthConsent.clientId, userId: oauthConsent.userId });
    // Tokens carry their grant's home team; with the team gone they'd claim a team that doesn't exist.
    await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.referenceId, accountId));
    await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.referenceId, accountId));
    // A grant whose home was another team keeps working there; one that reaches no team now ends (drizzle/0038).
    const grants = new Map(consents.filter((c) => c.userId).map((c) => [`${c.clientId}\n${c.userId}`, c]));
    for (const g of grants.values()) await tx.execute(sql`select tuesday_end_oauth_grant_if_unused(${g.clientId}, ${g.userId})`);
    // An app registered as the team's own (Better Auth's reference_id on the client) goes with it.
    await tx.delete(oauthClient).where(eq(oauthClient.referenceId, accountId));
    await tx.update(session).set({ activeOrganizationId: null }).where(eq(session.activeOrganizationId, accountId));

    // Everything else has account_id (or organization_id) with on delete cascade.
    await tx.delete(organization).where(eq(organization.id, accountId));
    return { files: fileCount };
  });
}

const isOwner = (role: string) => role.split(",").map((r) => r.trim()).includes("owner");

/**
 * Deletes a person's account. Refuses (conflict) while they are some team's only owner. In every team where they made
 * forms, rules, imports or invitations (columns that are not null and would cascade), those pass to the team's oldest
 * other owner. Their comments stay, with no author. Their own sign-in data (sessions, accounts, API tokens, OAuth
 * consents and tokens, calendar connection and syncs, preferences, notifications) cascades from user.
 */
export async function deleteUser(deps: Deps, userId: string): Promise<void> {
  const { db, storage } = deps;
  await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if (!person) throw notFound("Account");

    const memberships = await tx.select({ accountId: member.organizationId, role: member.role, name: organization.name })
      .from(member).innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, userId)).orderBy(asc(member.createdAt));
    const made = await tx.execute<{ account_id: string }>(sql`
      select account_id from ${forms} where created_by = ${userId}
      union select account_id from ${automations} where created_by = ${userId}
      union select account_id from ${importJobs} where created_by = ${userId}
      union select organization_id from ${invitation} where inviter_id = ${userId}`);
    // Two owners of one team leaving at once must not both count the other as staying: one waits for the other here.
    if (memberships.length) {
      await tx.select({ id: organization.id }).from(organization)
        .where(inArray(organization.id, memberships.map((m) => m.accountId))).orderBy(asc(organization.id)).for("no key update");
    }
    const teamIds = [...new Set([...memberships.map((m) => m.accountId), ...made.rows.map((r) => r.account_id)])];

    const heirs = new Map<string, string>();
    const onlyOwner: string[] = [];
    for (const accountId of teamIds) {
      const others = await tx.select({ userId: member.userId, role: member.role }).from(member)
        .where(and(eq(member.organizationId, accountId), ne(member.userId, userId))).orderBy(asc(member.createdAt), asc(member.id));
      const heir = others.find((o) => isOwner(o.role));
      const mine = memberships.find((m) => m.accountId === accountId);
      if (heir) heirs.set(accountId, heir.userId);
      // No other member means they're the only owner whatever their role says.
      else if (mine && (isOwner(mine.role) || others.length === 0)) onlyOwner.push(mine.name);
      else if (others[0]) heirs.set(accountId, others[0].userId);
    }
    if (onlyOwner.length) {
      throw conflict(`You're the only owner of ${listNames(onlyOwner)}. Make someone else an owner, or delete the team first.`);
    }

    for (const [accountId, heir] of heirs) {
      await tx.update(forms).set({ createdBy: heir }).where(and(eq(forms.accountId, accountId), eq(forms.createdBy, userId)));
      await tx.update(automations).set({ createdBy: heir }).where(and(eq(automations.accountId, accountId), eq(automations.createdBy, userId)));
      await tx.update(importJobs).set({ createdBy: heir }).where(and(eq(importJobs.accountId, accountId), eq(importJobs.createdBy, userId)));
      await tx.update(invitation).set({ inviterId: heir }).where(and(eq(invitation.organizationId, accountId), eq(invitation.inviterId, userId)));
    }
    // Imports left (a team with no members at all) cascade with the person: their bytes go first.
    const orphanImports = await tx.select({ id: importJobs.id }).from(importJobs)
      .where(and(eq(importJobs.createdBy, userId), eq(importJobs.source, "file")));
    if (orphanImports.length && storage) await Promise.all(orphanImports.map((j) => storage.delete(importKey(j.id))));

    // An app they registered that others also use stays, with no owner; one only they used goes with them.
    const used = tx.select({ clientId: oauthConsent.clientId }).from(oauthConsent)
      .where(and(isNotNull(oauthConsent.userId), ne(oauthConsent.userId, userId)));
    await tx.update(oauthClient).set({ userId: null }).where(and(eq(oauthClient.userId, userId), inArray(oauthClient.clientId, used)));

    await tx.delete(user).where(eq(user.id, userId));
  });
}

function listNames(names: string[]): string {
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Removes the bytes and rows of files deleted (or whose item, board, doc or folder was deleted) over PURGE_AFTER_DAYS
 * ago, at most `limit`, and the bytes of files whose rows went with a workspace, group or column deleted for good
 * (removed_files). Bytes first, then the row; a file whose bytes fail to delete keeps its row for the next run.
 * Without storage it does nothing (rows are the only record of the keys). Returns how many files were removed.
 */
export async function purgeFiles(deps: Deps, opts: { now: Date; limit: number }): Promise<number> {
  const { db, storage } = deps;
  if (!storage || opts.limit <= 0) return 0;
  const cutoff = new Date(opts.now.getTime() - PURGE_AFTER_DAYS * DAY_MS);
  const due = await db.select({ id: files.id, key: files.storageKey }).from(files)
    .leftJoin(items, eq(items.id, files.itemId))
    .leftJoin(boards, eq(boards.id, items.boardId))
    .leftJoin(docs, eq(docs.id, files.docId))
    .leftJoin(folders, eq(folders.id, files.folderId))
    .where(or(lt(files.deletedAt, cutoff), lt(items.deletedAt, cutoff), lt(boards.deletedAt, cutoff), lt(docs.deletedAt, cutoff), lt(folders.deletedAt, cutoff)))
    .orderBy(asc(files.id)).limit(opts.limit);
  let purged = 0;
  for (let i = 0; i < due.length; i += BATCH) {
    const batch = due.slice(i, i + BATCH);
    const results = await Promise.allSettled(batch.map((f) => storage.delete(f.key)));
    const gone = batch.filter((_, j) => results[j]!.status === "fulfilled").map((f) => f.id);
    if (gone.length) purged += (await db.delete(files).where(inArray(files.id, gone)).returning({ id: files.id })).length;
  }
  return purged + await purgeRemoved(db, storage, cutoff, opts.limit - purged);
}

/** Keys whose rows are already gone. A key that is in use again (its row was put back) is left alone. */
async function purgeRemoved(db: Db, storage: FileStorage, cutoff: Date, limit: number): Promise<number> {
  if (limit <= 0) return 0;
  const due = await db.select({ key: removedFiles.storageKey }).from(removedFiles)
    .where(and(lt(removedFiles.removedAt, cutoff), notExists(db.select({ id: files.id }).from(files).where(eq(files.storageKey, removedFiles.storageKey)))))
    .orderBy(asc(removedFiles.removedAt)).limit(limit);
  let purged = 0;
  for (let i = 0; i < due.length; i += BATCH) {
    const batch = due.slice(i, i + BATCH);
    const results = await Promise.allSettled(batch.map((f) => storage.delete(f.key)));
    const gone = batch.filter((_, j) => results[j]!.status === "fulfilled").map((f) => f.key);
    if (gone.length) purged += (await db.delete(removedFiles).where(inArray(removedFiles.storageKey, gone)).returning({ key: removedFiles.storageKey })).length;
  }
  return purged;
}
