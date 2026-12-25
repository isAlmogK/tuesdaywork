import { type SQL, and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { member, organization, user } from "../db/schema/auth.ts";
import { automations } from "../db/schema/automations.ts";
import { docs, files, folders } from "../db/schema/docs.ts";
import { forms } from "../db/schema/forms.ts";
import { emailMessages } from "../db/schema/mail.ts";
import { boards, columns, comments, groups, items, workspaces } from "../db/schema/work.ts";
import { boardCsv } from "../export/board-csv.ts";
import { defineAction } from "../runtime/define.ts";
import { notFound } from "../runtime/errors.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import type { ActionContext } from "../runtime/types.ts";
import { cleanFileName } from "./files.ts";

export const boardsExport = defineAction({
  name: "boards.export",
  description: "Export a board as CSV text: its groups, items and subitems, with names instead of ids (people are their emails, " +
    "labels their names, dates YYYY-MM-DD). The layout is monday.com's own export, so import.start can read the file back. " +
    "items counts items and subitems. To work with a board's data, items.list is the better tool.",
  input: z.object({ boardId: z.uuid() }),
  output: z.object({ fileName: z.string(), csv: z.string(), items: z.number() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const { name, csv, items } = await boardCsv(ctx, input.boardId);
    return { fileName: `${cleanFileName(name)}.csv`, csv, items };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// The full team export (Settings → Team → Export everything). The web app writes the zip; these two reads feed it, so
// one big team is many short transactions instead of one long one.

const UI_ONLY = "Exporting the whole team works only in the web app: Settings → Team";

/** A file's place, for its folder in the zip. boardId: it is on one of that board's items. */
const ExportFileSchema = z.object({
  id: z.string(), workspaceId: z.string(), folderId: z.string().nullable(), docId: z.string().nullable(), boardId: z.string().nullable(),
  name: z.string(), size: z.number(),
});

/** Live files: posted, and on nothing that was deleted. */
const liveFile = (ctx: ActionContext) => and(
  ctx.own(files), isNull(files.deletedAt), isNull(files.draftAt), isNull(items.deletedAt), isNull(boards.deletedAt), isNull(docs.deletedAt), isNull(folders.deletedAt),
);
const fileRows = (ctx: ActionContext, extra?: SQL) => ctx.tx
  .select({
    id: files.id, workspaceId: files.workspaceId, folderId: files.folderId, docId: files.docId, boardId: items.boardId, itemId: files.itemId,
    columnId: files.columnId, commentId: files.commentId, emailMessageId: files.emailMessageId, name: files.name, mime: files.mime, size: files.size,
    uploadedBy: files.uploadedBy, createdAt: files.createdAt,
  }).from(files)
  .leftJoin(items, eq(items.id, files.itemId)).leftJoin(boards, eq(boards.id, items.boardId))
  .leftJoin(docs, eq(docs.id, files.docId)).leftJoin(folders, eq(folders.id, files.folderId))
  .where(and(liveFile(ctx), extra)).orderBy(asc(files.id));

export const exportManifest = defineAction({
  name: "export.manifest",
  description: "What a full export of the team holds: its workspaces, folders, boards, docs and files, with the files' total size in bytes.",
  input: z.object({}),
  output: z.object({
    team: z.object({ id: z.string(), name: z.string() }),
    workspaces: z.array(z.object({ id: z.string(), name: z.string() })),
    folders: z.array(z.object({ id: z.string(), workspaceId: z.string(), parentId: z.string().nullable(), name: z.string() })),
    boards: z.array(z.object({ id: z.string(), workspaceId: z.string(), folderId: z.string().nullable(), name: z.string() })),
    docs: z.array(z.object({ id: z.string(), workspaceId: z.string(), folderId: z.string().nullable(), title: z.string() })),
    files: z.array(ExportFileSchema),
    filesBytes: z.number(),
  }),
  kind: "read",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx) {
    const [team] = await ctx.tx.select({ id: organization.id, name: organization.name }).from(organization).where(eq(organization.id, ctx.accountId));
    if (!team) throw notFound("Team");
    const found = await fileRows(ctx);
    return {
      team,
      workspaces: await ctx.tx.select({ id: workspaces.id, name: workspaces.name }).from(workspaces)
        .where(ctx.own(workspaces)).orderBy(asc(workspaces.position), asc(workspaces.createdAt)),
      folders: await ctx.tx.select({ id: folders.id, workspaceId: folders.workspaceId, parentId: folders.parentId, name: folders.name }).from(folders)
        .where(and(ctx.own(folders), isNull(folders.deletedAt))).orderBy(asc(folders.position), asc(folders.createdAt)),
      boards: await ctx.tx.select({ id: boards.id, workspaceId: boards.workspaceId, folderId: boards.folderId, name: boards.name }).from(boards)
        .where(and(ctx.own(boards), isNull(boards.deletedAt))).orderBy(asc(boards.position), asc(boards.createdAt)),
      docs: await ctx.tx.select({ id: docs.id, workspaceId: docs.workspaceId, folderId: docs.folderId, title: docs.title }).from(docs)
        .where(and(ctx.own(docs), isNull(docs.deletedAt))).orderBy(asc(docs.title), asc(docs.id)),
      files: found.map((f) => ({ id: f.id, workspaceId: f.workspaceId, folderId: f.folderId, docId: f.docId, boardId: f.boardId, name: f.name, size: f.size })),
      filesBytes: found.reduce((sum, f) => sum + f.size, 0),
    };
  },
});

export const EXPORT_KINDS = [
  "workspaces", "folders", "boards", "items", "updates", "docs", "files", "automations", "forms", "emails", "members",
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
/** Emails carry their whole text, and a board all its columns, so their pages are shorter. */
const PAGE: Partial<Record<ExportKind, number>> = { boards: 100, emails: 200 };
const DEFAULT_PAGE = 1000;

type Row = Record<string, unknown>;
const iso = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));

/**
 * One page of a kind, in id order. Columns are picked by name, never all of them, so a column added later stays out
 * until someone decides it belongs in an export: forms.token, automations.webhook_secret and mailboxes.secret never do.
 */
const read: Record<ExportKind, (ctx: ActionContext, after: string | undefined, limit: number) => Promise<Row[]>> = {
  workspaces: (ctx, after, limit) => ctx.tx.select({
    id: workspaces.id, name: workspaces.name, description: workspaces.description, icon: workspaces.icon, color: workspaces.color, position: workspaces.position,
    createdAt: workspaces.createdAt, updatedAt: workspaces.updatedAt,
  }).from(workspaces).where(and(ctx.own(workspaces), past(workspaces.id, after))).orderBy(asc(workspaces.id)).limit(limit),
  folders: (ctx, after, limit) => ctx.tx.select({
    id: folders.id, workspaceId: folders.workspaceId, parentId: folders.parentId, name: folders.name, icon: folders.icon, color: folders.color,
    position: folders.position, createdAt: folders.createdAt, updatedAt: folders.updatedAt,
  }).from(folders).where(and(ctx.own(folders), isNull(folders.deletedAt), past(folders.id, after))).orderBy(asc(folders.id)).limit(limit),
  async boards(ctx, after, limit) {
    const rows = await ctx.tx.select({
      id: boards.id, workspaceId: boards.workspaceId, folderId: boards.folderId, name: boards.name, description: boards.description, icon: boards.icon,
      color: boards.color, position: boards.position, views: boards.views, createdAt: boards.createdAt, updatedAt: boards.updatedAt,
    }).from(boards).where(and(ctx.own(boards), isNull(boards.deletedAt), past(boards.id, after))).orderBy(asc(boards.id)).limit(limit);
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const g = await ctx.tx.select({ boardId: groups.boardId, id: groups.id, name: groups.name, color: groups.color, position: groups.position })
      .from(groups).where(and(ctx.own(groups), inArray(groups.boardId, ids))).orderBy(asc(groups.position));
    const c = await ctx.tx.select({
      boardId: columns.boardId, id: columns.id, scope: columns.scope, type: columns.type, title: columns.title, settings: columns.settings, position: columns.position,
    }).from(columns).where(and(ctx.own(columns), inArray(columns.boardId, ids))).orderBy(asc(columns.position));
    const of = <T extends { boardId: string }>(all: T[], id: string) => all.filter((x) => x.boardId === id).map(({ boardId: _, ...rest }) => rest);
    return rows.map((r) => ({ ...r, groups: of(g, r.id), columns: of(c, r.id) }));
  },
  items: (ctx, after, limit) => ctx.tx.select({
    id: items.id, boardId: items.boardId, groupId: items.groupId, parentId: items.parentId, name: items.name, position: items.position, values: items.values,
    createdBy: items.createdBy, createdAt: items.createdAt, updatedAt: items.updatedAt,
  }).from(items).innerJoin(boards, eq(boards.id, items.boardId))
    .where(and(ctx.own(items), isNull(items.deletedAt), isNull(boards.deletedAt), past(items.id, after))).orderBy(asc(items.id)).limit(limit),
  updates: (ctx, after, limit) => ctx.tx.select({
    id: comments.id, itemId: comments.itemId, authorId: comments.authorId, body: comments.body, mentions: comments.mentions,
    createdAt: comments.createdAt, updatedAt: comments.updatedAt,
  }).from(comments).innerJoin(items, eq(items.id, comments.itemId)).innerJoin(boards, eq(boards.id, items.boardId))
    .where(and(ctx.own(comments), isNull(items.deletedAt), isNull(boards.deletedAt), past(comments.id, after))).orderBy(asc(comments.id)).limit(limit),
  // The words are in the docs' own Markdown files.
  docs: (ctx, after, limit) => ctx.tx.select({
    id: docs.id, workspaceId: docs.workspaceId, folderId: docs.folderId, title: docs.title, createdBy: docs.createdBy, updatedBy: docs.updatedBy,
    createdAt: docs.createdAt, updatedAt: docs.updatedAt,
  }).from(docs).where(and(ctx.own(docs), isNull(docs.deletedAt), past(docs.id, after))).orderBy(asc(docs.id)).limit(limit),
  files: (ctx, after, limit) => fileRows(ctx, past(files.id, after)).limit(limit),
  automations: (ctx, after, limit) => ctx.tx.select({
    id: automations.id, boardId: automations.boardId, name: automations.name, enabled: automations.enabled, trigger: automations.trigger,
    conditions: automations.conditions, actions: automations.actions, createdBy: automations.createdBy, createdAt: automations.createdAt, updatedAt: automations.updatedAt,
  }).from(automations).innerJoin(boards, eq(boards.id, automations.boardId))
    .where(and(ctx.own(automations), isNull(boards.deletedAt), past(automations.id, after))).orderBy(asc(automations.id)).limit(limit),
  forms: (ctx, after, limit) => ctx.tx.select({
    id: forms.id, boardId: forms.boardId, title: forms.title, intro: forms.intro, questions: forms.questions, groupId: forms.groupId, afterSubmit: forms.afterSubmit,
    access: forms.access, enabled: forms.enabled, design: forms.design, draft: forms.draft, publishedAt: forms.publishedAt, createdBy: forms.createdBy,
    createdAt: forms.createdAt, updatedAt: forms.updatedAt,
  }).from(forms).innerJoin(boards, eq(boards.id, forms.boardId))
    .where(and(ctx.own(forms), isNull(boards.deletedAt), past(forms.id, after))).orderBy(asc(forms.id)).limit(limit),
  emails: (ctx, after, limit) => ctx.tx.select({
    id: emailMessages.id, boardId: emailMessages.boardId, itemId: emailMessages.itemId, contactItemId: emailMessages.contactItemId, mailboxAddress: emailMessages.mailboxAddress,
    threadKey: emailMessages.threadKey, messageId: emailMessages.messageId, inReplyTo: emailMessages.inReplyTo, direction: emailMessages.direction,
    fromAddress: emailMessages.fromAddress, fromName: emailMessages.fromName, to: emailMessages.to, cc: emailMessages.cc, subject: emailMessages.subject,
    bodyText: emailMessages.bodyText, status: emailMessages.status, sentAt: emailMessages.sentAt, sentBy: emailMessages.sentBy, handledAt: emailMessages.handledAt,
    handledBy: emailMessages.handledBy, label: emailMessages.label, labelReason: emailMessages.labelReason, followUpOn: emailMessages.followUpOn,
  }).from(emailMessages).innerJoin(boards, eq(boards.id, emailMessages.boardId)).leftJoin(items, eq(items.id, emailMessages.itemId))
    .where(and(ctx.own(emailMessages), isNull(boards.deletedAt), or(isNull(emailMessages.itemId), isNull(items.deletedAt)), past(emailMessages.id, after)))
    .orderBy(asc(emailMessages.id)).limit(limit),
  // The member table has no row-level security, so it is filtered by account here, as in members.list.
  async members(ctx, after, limit) {
    const rows = await ctx.tx.select({ id: user.id, name: user.name, email: user.email, role: member.role }).from(member)
      .innerJoin(user, eq(user.id, member.userId)).where(and(eq(member.organizationId, ctx.accountId), past(user.id, after))).orderBy(asc(user.id)).limit(limit);
    return rows.map((r) => ({ userId: r.id, name: r.name, email: r.email, role: roleFromMemberRole(r.role) }));
  },
};

function past(id: AnyPgColumn, after: string | undefined): SQL | undefined {
  return after === undefined ? undefined : gt(id, after);
}

export const exportRecords = defineAction({
  name: "export.records",
  description: "One page of a full export's records of a kind, in id order: pass next as after until it is null. Passwords, tokens and keys are never in them.",
  input: z.object({ kind: z.enum(EXPORT_KINDS), after: z.string().min(1).max(100).optional(), limit: z.number().int().min(1).max(DEFAULT_PAGE).optional() }),
  output: z.object({ records: z.array(z.record(z.string(), z.unknown())), next: z.string().nullable() }),
  kind: "read",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, { kind, after, limit = PAGE[kind] ?? DEFAULT_PAGE }) {
    const rows = await read[kind](ctx, after, limit);
    const last = rows.at(-1);
    return { records: iso(rows), next: rows.length < limit || !last ? null : String(last.id ?? last.userId) };
  },
});
