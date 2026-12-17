import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { IMPORT_SOURCES, IMPORT_STATUSES, importJobs } from "../db/schema/docs.ts";
import { type ImportTarget, checkDescription } from "../import/check.ts";
import { createRows, createStructure, errorSummary, prepareAppend } from "../import/engine.ts";
import { type BoardDescription, BoardDescriptionSchema, type CheckedBoard, IMPORT_LIMITS, type ImportProblem, rowCount } from "../import/description.ts";
import { parseSpreadsheet } from "../import/parse.ts";
import { defineAction } from "../runtime/define.ts";
import { TuesdayError, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { MAX_UPLOAD_BYTES, importKey, readAll } from "../storage/storage.ts";
import { boardDetail, loadBoard } from "./boards.ts";
import { listMembers } from "./members.ts";
import { loadWorkspace } from "./workspaces.ts";

const Id = z.uuid();
type JobRow = typeof importJobs.$inferSelect;
const Path = z.object({ path: z.string(), reason: z.string() });

export const ImportReportSchema = z.object({
  boardName: z.string(),
  total: z.number(),
  created: z.object({ groups: z.number(), columns: z.number(), items: z.number(), subitems: z.number() }),
  unmatchedPeople: z.array(z.string()),
  skipped: z.array(Path),
  notes: z.array(z.string()),
  failure: z.object({ path: z.string(), message: z.string() }).nullable(),
});
export type ImportReport = z.infer<typeof ImportReportSchema>;

export const ImportPreviewSchema = z.object({
  jobId: z.string(),
  status: z.literal("previewed"),
  source: z.enum(IMPORT_SOURCES),
  /** The existing board the items are added to; null when the import creates a board. */
  boardId: z.string().nullable(),
  board: z.object({ name: z.string(), workspaceId: z.string() }),
  columns: z.array(z.object({ title: z.string(), type: z.string(), scope: z.enum(["item", "subitem"]), readOnly: z.boolean(), labels: z.array(z.string()) })),
  groups: z.array(z.object({ name: z.string(), items: z.number() })),
  counts: z.object({ items: z.number(), subitems: z.number(), rows: z.number() }),
  unmatchedPeople: z.array(z.string()),
  notes: z.array(z.string()),
  skipped: z.array(Path),
});

export const ImportStatusSchema = z.object({
  jobId: z.string(),
  source: z.enum(IMPORT_SOURCES),
  status: z.enum(IMPORT_STATUSES),
  boardId: z.string().nullable(),
  progress: z.object({ done: z.number(), total: z.number() }),
  report: ImportReportSchema,
  expired: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const emptyReport = (boardName = "", total = 0): ImportReport => ({
  boardName, total, created: { groups: 0, columns: 0, items: 0, subitems: 0 }, unmatchedPeople: [], skipped: [], notes: [], failure: null,
});

export function readReport(json: unknown): ImportReport {
  const parsed = ImportReportSchema.safeParse(json);
  return parsed.success ? parsed.data : emptyReport();
}

export function statusOf(job: JobRow): z.input<typeof ImportStatusSchema> {
  const report = readReport(job.report);
  return {
    jobId: job.id, source: job.source, status: job.status, boardId: job.boardId,
    progress: { done: report.created.items + report.created.subitems, total: report.total },
    report, expired: job.clearedAt !== null, createdAt: job.createdAt.toISOString(), updatedAt: job.updatedAt.toISOString(),
  };
}

export async function loadJob(ctx: ActionContext, jobId: string): Promise<JobRow> {
  const [row] = await ctx.tx.select().from(importJobs).where(and(ctx.own(importJobs), eq(importJobs.id, jobId)));
  if (!row) throw notFound("Import");
  return row;
}

/**
 * Lazy cleanup (there is no scheduler): jobs not updated for 7 days lose their board description and uploaded file.
 * The boards they created stay.
 */
export async function clearExpiredImports(ctx: ActionContext, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - IMPORT_LIMITS.keepDays * 86_400_000);
  const cleared = await ctx.tx.update(importJobs).set({ description: null, clearedAt: now })
    .where(and(ctx.own(importJobs), isNull(importJobs.clearedAt), lt(importJobs.updatedAt, cutoff)))
    .returning({ id: importJobs.id, source: importJobs.source });
  for (const job of cleared) if (job.source === "file") await ctx.storage?.delete(importKey(job.id)).catch(() => undefined);
}

/**
 * One invalid error with every problem: the message lists up to 100 as "- path: message" lines; details has the
 * checker's list. `total` is every problem found, which can be more than the list holds (the checker caps it).
 */
export function problemsError(problems: ImportProblem[], what: string, total = problems.length) {
  const shown = problems.slice(0, 100).map((p) => `- ${p.path}: ${p.message}`);
  const more = total > 100 ? [`- …and ${total - 100} more`] : [];
  const head = `${what} has ${total} problem${total === 1 ? "" : "s"}. Fix them and call import.start again.`;
  return invalid([head, ...shown, ...more].join("\n"), { problems });
}

function check(desc: BoardDescription, emails: string[], what: string, target?: ImportTarget) {
  const result = checkDescription(desc, emails, target);
  if (result.problems.length) throw problemsError(result.problems, what, result.problemCount);
  return result;
}

function newReport(board: CheckedBoard, unmatchedPeople: string[], notes: string[], skipped: ImportReport["skipped"]): ImportReport {
  return { ...emptyReport(board.name, rowCount(board)), unmatchedPeople, notes, skipped };
}

function previewOf(jobId: string, source: JobRow["source"], board: CheckedBoard, report: ImportReport): z.input<typeof ImportPreviewSchema> {
  const subitems = board.items.reduce((n, i) => n + i.subitems.length, 0);
  const column = (scope: "item" | "subitem") => (c: CheckedBoard["columns"][number]) => ({
    title: c.title, type: c.type, scope, readOnly: c.readOnly, labels: c.labels.map((l) => l.name),
  });
  return {
    jobId, status: "previewed", source, boardId: board.append?.boardId ?? null,
    board: { name: board.name, workspaceId: board.workspaceId },
    columns: [...board.columns.map(column("item")), ...board.subitemColumns.map(column("subitem"))],
    groups: board.groups.map((g) => ({ name: g.name, items: board.items.filter((i) => i.group === g.name).length })),
    counts: { items: board.items.length, subitems, rows: board.items.length + subitems },
    unmatchedPeople: report.unmatchedPeople, notes: report.notes, skipped: report.skipped,
  };
}

export const importUpload = defineAction({
  name: "import.upload",
  description: "Record an .xlsx or .csv file the web app's import upload route stored. Preview it with import.start.",
  uiOnly: "Upload files to import in Tuesday's Settings → Import. Agents send a board description to import.start instead.",
  input: z.object({ uploadId: Id, fileName: z.string().trim().min(1).max(255), size: z.number().int().min(1).max(MAX_UPLOAD_BYTES) }),
  output: z.object({ uploadId: z.string() }),
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    await clearExpiredImports(ctx);
    if (!/\.(xlsx|csv)$/i.test(input.fileName)) throw invalid("Upload an .xlsx or .csv file");
    if (!(await ctx.storage?.exists(importKey(input.uploadId)))) throw invalid("Upload the file first");
    const [row] = await ctx.tx.insert(importJobs).values({
      id: input.uploadId, accountId: ctx.accountId, createdBy: ctx.actor.userId, source: "file", status: "uploaded",
      fileName: input.fileName, report: emptyReport(),
    }).onConflictDoNothing().returning({ id: importJobs.id });
    if (!row) throw invalid("This upload was already recorded");
    return { uploadId: input.uploadId };
  },
});

export const importStart = defineAction({
  name: "import.start",
  description:
    "Check a board to import (admins) and return a preview; nothing is created yet. Pass description: { workspaceId, name, " +
    "columns: [{ title, type, labels? }], subitemColumns?, groups: [{ name, color? }], items: [{ group, name, values, subitems? }] }. " +
    "values are keyed by column title and plain: a status, priority or dropdown by its label name, people by email, dates as " +
    "YYYY-MM-DD, a timeline as { from, to }, numbers as numbers, links as URLs, checkboxes as true or false. Unsupported column " +
    "types come in as read-only text; file columns as links. Or pass uploadId (a file uploaded in the web app) with workspaceId. " +
    "Every problem comes back at once with its path (for example items[12].values.Status); fix them all and call again. " +
    "Then import.run, or import.step until done. Limits: 20,000 rows and 100 columns per call. A big board goes in several " +
    "calls of about 100 KB each: the first creates the board, and each later one passes description.boardId (instead of " +
    "workspaceId and name) to add its items after the board's items; its columns must be on the board, and missing groups " +
    "and labels are added.",
  input: z.object({
    description: BoardDescriptionSchema.optional(),
    uploadId: Id.optional(),
    workspaceId: Id.optional().describe("For an uploaded file: the workspace to create the board in"),
    name: z.string().trim().min(1).max(100).optional().describe("For an uploaded file: the board's name (default: from the file)"),
  }).refine((i) => (i.description ? 1 : 0) + (i.uploadId ? 1 : 0) === 1, { message: "Pass description or uploadId" }),
  output: ImportPreviewSchema,
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    await clearExpiredImports(ctx);
    const emails = (await listMembers(ctx)).map((m) => m.email);
    if (input.description) {
      const { boardId, workspaceId } = input.description;
      let target: ImportTarget | undefined;
      if (boardId) {
        const b = await boardDetail(ctx, boardId);
        target = { id: b.id, workspaceId: b.workspaceId, name: b.name, groups: b.groups, columns: b.columns };
      } else if (workspaceId) await loadWorkspace(ctx, workspaceId);
      const result = check(input.description, emails, "The board description", target);
      const report = newReport(result.board, result.unmatchedPeople, result.notes, []);
      const jobId = randomUUID();
      await ctx.tx.insert(importJobs).values({
        id: jobId, accountId: ctx.accountId, createdBy: ctx.actor.userId, source: "description", status: "previewed",
        description: result.board as unknown as Record<string, unknown>, report,
      });
      return previewOf(jobId, "description", result.board, report);
    }

    const job = await loadJob(ctx, input.uploadId!);
    if (job.source !== "file" || job.clearedAt || (job.status !== "uploaded" && job.status !== "previewed")) {
      throw invalid("This upload was already imported or has expired. Upload the file again.");
    }
    if (!input.workspaceId) throw invalid("Choose the workspace to import into (workspaceId)");
    await loadWorkspace(ctx, input.workspaceId);
    if (!ctx.storage) throw invalid("File storage isn't set up on this server");
    const stream = await ctx.storage.get(importKey(job.id));
    if (!stream) throw invalid("The uploaded file is missing. Upload it again.");
    const parsed = await parseSpreadsheet(await readAll(stream, IMPORT_LIMITS.uploadBytes), job.fileName ?? "upload.csv");
    const desc = BoardDescriptionSchema.safeParse({ ...parsed.description, name: input.name ?? parsed.description.name, workspaceId: input.workspaceId });
    if (!desc.success) throw invalid("The file couldn't be read as a board");
    const result = check(desc.data, emails, "The file");
    const skipped = parsed.skipped.map((s) => ({ path: `row ${s.row}`, reason: s.reason }));
    const report = newReport(result.board, result.unmatchedPeople, [...parsed.notes, ...result.notes], skipped);
    await ctx.tx.update(importJobs)
      .set({ status: "previewed", description: result.board as unknown as Record<string, unknown>, report, cursor: 0, updatedAt: new Date() })
      .where(and(ctx.own(importJobs), eq(importJobs.id, job.id)));
    return previewOf(job.id, "file", result.board, report);
  },
});

export const importStatus = defineAction({
  name: "import.status",
  description: "An import's status (uploaded, previewed, running, done, failed), its progress in rows and its report (admins).",
  input: z.object({ jobId: Id }),
  output: ImportStatusSchema,
  kind: "read",
  role: "admin",
  async run(ctx, input) {
    await clearExpiredImports(ctx);
    return statusOf(await loadJob(ctx, input.jobId));
  },
});

export const importStep = defineAction({
  name: "import.step",
  description:
    "Run the next step of an import (admins). The first step creates the board, groups and columns (adding to a board: the " +
    "groups and labels it lacks); each later step creates " +
    "the next ~200 rows and returns progress. Call it until status is done. If a step fails, the job is failed with the row " +
    "and the reason; calling import.step again resumes from that row.",
  input: z.object({ jobId: Id }),
  output: ImportStatusSchema,
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    await clearExpiredImports(ctx);
    // Locked: a doubled call waits here, then sees the moved cursor, so no row is created twice.
    const [job] = await ctx.tx.select().from(importJobs).where(and(ctx.own(importJobs), eq(importJobs.id, input.jobId))).for("update");
    if (!job) throw notFound("Import");
    if (job.status === "done") return statusOf(job);
    if (job.status === "uploaded") throw invalid("Preview this upload with import.start first");
    if (job.clearedAt || !job.description) throw invalid("This import expired after 7 days. Start it again with import.start.");
    const board = job.description as unknown as CheckedBoard;
    const report = readReport(job.report);
    let patch: Partial<typeof importJobs.$inferInsert> = {};

    if (!job.boardId) {
      const append = board.append;
      let made: { boardId: string; groups: number; columns: number } | null = null;
      try {
        made = await ctx.tx.transaction(async (tx) => {
          const sctx = { ...ctx, tx };
          if (append) {
            await loadBoard(sctx, append.boardId).catch(() => {
              throw invalid("The board was deleted. Start the import again.");
            });
            return { boardId: append.boardId, columns: 0, ...(await prepareAppend(sctx, append)) };
          }
          await loadWorkspace(sctx, board.workspaceId);
          return { boardId: await createStructure(sctx, board), groups: board.groups.length, columns: board.columns.length + board.subitemColumns.length };
        });
      } catch (err) {
        if (!(err instanceof TuesdayError)) console.error("[tuesday] import failed preparing the board", errorSummary(err));
        const fallback = append ? "Tuesday couldn't add the groups and labels to the board" : "Tuesday couldn't create the board";
        report.failure = { path: "board", message: err instanceof TuesdayError ? err.message : fallback };
        patch = { status: "failed", report };
      }
      if (made) {
        // Outside the try: if logging fails, the whole step (board included) rolls back rather than leaving a board
        // the job doesn't know about, which the next step would create again.
        report.created.groups = made.groups;
        report.created.columns = made.columns;
        report.failure = null;
        patch = { boardId: made.boardId, status: "running", report };
        await ctx.log({
          action: append ? "import.append" : "import.board", targetType: "board", targetId: made.boardId,
          after: { name: board.name, jobId: job.id, ...(append ? { items: board.items.length } : {}) },
        });
        if (!append) ctx.emit("board.created", { boardId: made.boardId, workspaceId: board.workspaceId });
      }
    } else {
      const live = await loadBoard(ctx, job.boardId).then(() => true, () => false);
      if (!live) {
        report.failure = { path: "board", message: "The board was deleted. Start the import again." };
        patch = { status: "failed", report };
      } else {
        const rows = await createRows(ctx, board, job.boardId, job.cursor);
        report.created.items += rows.created.items;
        report.created.subitems += rows.created.subitems;
        report.unmatchedPeople = [...new Set([...report.unmatchedPeople, ...rows.unmatched])].sort();
        report.failure = rows.failure;
        const finished = !rows.failure && rows.next >= board.items.length;
        patch = { cursor: rows.next, report, status: rows.failure ? "failed" : finished ? "done" : "running" };
        if (rows.created.items) ctx.emit("items.imported", { boardId: job.boardId, count: rows.created.items + rows.created.subitems });
      }
    }
    const [updated] = await ctx.tx.update(importJobs).set({ ...patch, updatedAt: new Date() })
      .where(and(ctx.own(importJobs), eq(importJobs.id, job.id))).returning();
    return statusOf(updated!);
  },
});

type Status = z.output<typeof ImportStatusSchema>;
const progressMessage = (s: Status) =>
  s.status === "failed" ? `Stopped at ${s.report.failure?.path ?? "a row"}` : s.progress.done === 0 ? "Created the board" : `Created ${s.progress.done} of ${s.progress.total} rows`;

/**
 * Each running import.run holds two pool connections (its own idle transaction and the current step's), so this process
 * runs at most `concurrent` of them; more would exhaust the pool and leave every nested step waiting for a connection.
 * Mutable so tests can lower it.
 */
export const importRunLimits = { concurrent: 3 };
let activeRuns = 0;

export const importRun = defineAction({
  name: "import.run",
  description: "Run an import to the end (admins): import.step until done or failed, with progress after each step. Use it after import.start returns a preview. A failed import resumes from its row.",
  input: z.object({ jobId: Id }),
  output: ImportStatusSchema,
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    if (activeRuns >= importRunLimits.concurrent) throw invalid("Too many imports are running. Try again in a minute.");
    activeRuns += 1;
    try {
      // Each step runs in its own transaction (ctx.call), so the rows of finished steps stay even if a later one fails.
      // This action's own transaction locks no rows: import.step locks the job row, and a row lock held here would make
      // the nested step wait on it forever. It takes only an advisory lock on the job id, which import.step never takes.
      // import.status comes first, so another account's job id is not_found rather than "already running".
      let status = (await ctx.call("import.status", { jobId: input.jobId })) as Status;
      const locked = await ctx.tx.execute(sql`select pg_try_advisory_xact_lock(hashtext(${input.jobId})) as locked`);
      if (!(locked.rows[0] as { locked: boolean } | undefined)?.locked) throw invalid("This import is already running.");
      for (let guard = 0; status.status !== "done" && guard < 1000; guard++) {
        status = (await ctx.call("import.step", { jobId: input.jobId })) as Status;
        await ctx.progress({ progress: status.progress.done, total: status.progress.total, message: progressMessage(status) });
        if (status.status === "failed") break;
      }
      return status;
    } finally {
      activeRuns -= 1;
    }
  },
});
