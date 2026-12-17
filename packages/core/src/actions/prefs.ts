import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { userPrefs } from "../db/schema/my-work.ts";
import { safeTimeZone } from "../my-work/days.ts";
import { EMAIL_KINDS, EMAIL_PREF_COLUMN } from "../notification-email/kinds.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";

const EmailPrefsSchema = z.object({ mention: z.boolean(), assigned: z.boolean(), comment: z.boolean() });

export const PrefsSchema = z.object({
  timeZone: z.string().nullable(), defaultBoardId: z.string().nullable(),
  /** Boards left out of your My Work (myWork.hideBoard). */
  hiddenBoardIds: z.array(z.string()),
  /** Standup days, ISO weekdays (1 = Monday), sorted. */
  standupDays: z.array(z.number()),
  /** Notification emails per kind, for this team. All on by default. */
  email: EmailPrefsSchema,
  /** Whether this server can send email at all (SMTP_URL is set). */
  emailEnabled: z.boolean(),
});
export type Prefs = z.infer<typeof PrefsSchema>;

export async function loadPrefs(ctx: ActionContext): Promise<Prefs> {
  const [row] = await ctx.tx.select().from(userPrefs).where(and(ctx.own(userPrefs), eq(userPrefs.userId, ctx.actor.userId)));
  return {
    timeZone: row?.timeZone ?? null, defaultBoardId: row?.defaultBoardId ?? null, hiddenBoardIds: row?.hiddenBoardIds ?? [],
    standupDays: row?.standupDays ?? [],
    email: { mention: row?.emailMentions ?? true, assigned: row?.emailAssigned ?? true, comment: row?.emailComments ?? true },
    emailEnabled: ctx.mail !== undefined,
  };
}

export const effectiveTimeZone = (prefs: Prefs) => safeTimeZone(prefs.timeZone);

export const prefsGet = defineAction({
  name: "prefs.get",
  description: "Your preferences in this team: time zone (null means UTC), default board for quick add, the boards hidden from your My Work (hiddenBoardIds), notification emails per kind (email) and whether the server can send email (emailEnabled). standupDays: your standup days, ISO weekdays 1 (Monday) to 7 (Sunday), for myWork.standup.",
  input: z.object({}),
  output: PrefsSchema,
  kind: "read",
  role: "member",
  run: (ctx) => loadPrefs(ctx),
});

export const prefsUpdate = defineAction({
  name: "prefs.update",
  description: "Change your time zone (an IANA name like Europe/London) or default board for quick add. null clears. email turns notification emails on or off per kind (mention, assigned, comment) for this team. standupDays: your standup days, ISO weekdays 1 (Monday) to 7 (Sunday), for myWork.standup.",
  input: z.object({
    timeZone: z.string().max(64).nullable().optional(), defaultBoardId: z.uuid().nullable().optional(),
    email: z.object({ mention: z.boolean().optional(), assigned: z.boolean().optional(), comment: z.boolean().optional() }).strict().optional(),
    standupDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  }),
  output: PrefsSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if (input.timeZone && safeTimeZone(input.timeZone) !== input.timeZone) throw invalid(`Unknown time zone: ${input.timeZone}`);
    if (input.defaultBoardId) await loadBoard(ctx, input.defaultBoardId);
    const current = await loadPrefs(ctx);
    const email = { ...current.email, ...Object.fromEntries(Object.entries(input.email ?? {}).filter(([, v]) => v !== undefined)) } as Prefs["email"];
    const next = {
      timeZone: input.timeZone === undefined ? current.timeZone : input.timeZone,
      defaultBoardId: input.defaultBoardId === undefined ? current.defaultBoardId : input.defaultBoardId,
      standupDays: input.standupDays === undefined ? current.standupDays : [...new Set(input.standupDays)].sort((x, y) => x - y),
    };
    // Only the kinds given are written, so saving a time zone can't undo a one-click unsubscribe that commits meanwhile.
    // Standup days likewise, so a stale save from another tab or client can't drop a day saved meanwhile.
    const emailColumns = Object.fromEntries(EMAIL_KINDS.filter((k) => input.email?.[k] !== undefined).map((k) => [EMAIL_PREF_COLUMN[k], email[k]]));
    const values = {
      timeZone: next.timeZone, defaultBoardId: next.defaultBoardId,
      ...(input.standupDays === undefined ? {} : { standupDays: next.standupDays }), ...emailColumns, updatedAt: new Date(),
    };
    await ctx.tx.insert(userPrefs).values({ accountId: ctx.accountId, userId: ctx.actor.userId, ...values })
      .onConflictDoUpdate({ target: [userPrefs.accountId, userPrefs.userId], set: values });
    return { ...next, hiddenBoardIds: current.hiddenBoardIds, email, emailEnabled: current.emailEnabled };
  },
});
