import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "../ai/crypto.ts";
import { nextScheduleRun } from "../automations/time.ts";
import { teamTimeZone } from "../automations/zone.ts";
import { user } from "../db/schema/auth.ts";
import { automations } from "../db/schema/automations.ts";
import { accountSettings } from "../db/schema/my-work.ts";
import { safeTimeZone } from "../my-work/days.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, TuesdayError } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";

const UI_ONLY = "Manage the AI key in Tuesday's Settings → AI keys.";

/** The saved key as the page shows it: never the key, only its last 4 characters (null when it can't be decrypted). */
const KeySchema = z.object({
  last4: z.string().nullable(),
  addedBy: z.object({ userId: z.string(), name: z.string() }).nullable(),
  addedAt: z.string().nullable(),
}).nullable();

async function savedKey(ctx: Pick<ActionContext, "ai" | "tx" | "own">): Promise<z.infer<typeof KeySchema>> {
  // user is Better Auth's table (no account_id); tuesday_app may read its id, name and email. A person who left the team
  // keeps their user row, so their name still shows; a deleted user sets added_by null.
  const [row] = await ctx.tx
    .select({ key: accountSettings.anthropicKey, addedAt: accountSettings.anthropicKeyAddedAt, userId: user.id, name: user.name, email: user.email })
    .from(accountSettings).leftJoin(user, eq(user.id, accountSettings.anthropicKeyAddedBy))
    .where(ctx.own(accountSettings));
  if (!row?.key) return null;
  let last4: string | null = null;
  if (ctx.ai?.secret) {
    try {
      last4 = decryptSecret(row.key, ctx.ai.secret).slice(-4);
    } catch {
      // Encrypted with another TUESDAY_SECRET_KEY: the page asks for the key again.
    }
  }
  return {
    last4,
    addedBy: row.userId ? { userId: row.userId, name: row.name?.trim() || row.email! } : null,
    addedAt: row.addedAt?.toISOString() ?? null,
  };
}

export const settingsGetAi = defineAction({
  name: "settings.getAi",
  description: "Whether this team has an Anthropic key set, whether the server can use AI at all, and the saved key's last 4 characters, who added it and when.",
  input: z.object({}),
  output: z.object({ aiKeySet: z.boolean(), aiAvailable: z.boolean(), key: KeySchema }),
  kind: "read",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx) {
    const key = await savedKey(ctx);
    return { aiKeySet: key !== null, aiAvailable: Boolean(ctx.ai?.secret), key };
  },
});

export const settingsSetAiKey = defineAction({
  name: "settings.setAiKey",
  description: "Set or remove (null) the team's Anthropic API key. The key is checked first and stored encrypted.",
  input: z.object({ key: z.string().min(10).max(300).nullable() }),
  output: z.object({ aiKeySet: z.boolean(), key: KeySchema }),
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    let stored: string | null = null;
    if (input.key !== null) {
      const ai = ctx.ai;
      if (!ai?.secret) throw new TuesdayError("ai_key_missing", "Set TUESDAY_SECRET_KEY on the server to enable AI");
      try {
        await ai.provider.client(input.key).check();
      } catch (err) {
        // The provider's message could repeat the key it was given: never pass the key on.
        const reason = err instanceof Error ? err.message.split(input.key).join("…") : "unknown error";
        throw new TuesdayError("ai_failed", `Anthropic did not accept this key: ${reason}`);
      }
      stored = encryptSecret(input.key, ai.secret);
    }
    const now = new Date();
    const set = {
      anthropicKey: stored,
      anthropicKeyAddedBy: stored ? ctx.actor.userId : null,
      anthropicKeyAddedAt: stored ? now : null,
      updatedAt: now,
    };
    await ctx.tx.insert(accountSettings).values({ accountId: ctx.accountId, ...set })
      .onConflictDoUpdate({ target: accountSettings.accountId, set });
    // No activity entry: activity.target_id is a uuid and accounts are not.
    const key = await savedKey(ctx);
    return { aiKeySet: key !== null, key };
  },
});

const TimeZoneSchema = z.object({ timeZone: z.string().nullable(), effective: z.string() });

export const settingsGetTimeZone = defineAction({
  name: "settings.getTimeZone",
  description: "The team's time zone, an IANA name used by automation schedules and date triggers. timeZone is null until an admin sets it; effective is then UTC.",
  input: z.object({}),
  output: TimeZoneSchema,
  kind: "read",
  role: "member",
  async run(ctx) {
    const [row] = await ctx.tx.select({ timeZone: accountSettings.timeZone }).from(accountSettings).where(ctx.own(accountSettings));
    return { timeZone: row?.timeZone ?? null, effective: await teamTimeZone(ctx) };
  },
});

export const settingsSetTimeZone = defineAction({
  name: "settings.setTimeZone",
  description: "Set the team's time zone, an IANA name like Europe/London. Automation schedules and date triggers follow it.",
  input: z.object({ timeZone: z.string().min(1).max(64) }),
  output: TimeZoneSchema,
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    if (safeTimeZone(input.timeZone) !== input.timeZone) throw invalid(`Unknown time zone: ${input.timeZone}. Use an IANA name like Europe/London.`);
    const now = new Date();
    await ctx.tx.insert(accountSettings).values({ accountId: ctx.accountId, timeZone: input.timeZone, updatedAt: now })
      .onConflictDoUpdate({ target: accountSettings.accountId, set: { timeZone: input.timeZone, updatedAt: now } });
    const rules = await ctx.tx.select({ id: automations.id, trigger: automations.trigger }).from(automations)
      .where(and(ctx.own(automations), eq(automations.enabled, true)));
    for (const rule of rules) {
      if (rule.trigger.type !== "schedule") continue;
      await ctx.tx.update(automations).set({ nextRunAt: nextScheduleRun(rule.trigger, now, input.timeZone) })
        .where(and(ctx.own(automations), eq(automations.id, rule.id)));
    }
    // No activity entry: activity.target_id is a uuid and accounts are not.
    return { timeZone: input.timeZone, effective: input.timeZone };
  },
});
