import { randomBytes } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { encryptSecret } from "../ai/crypto.ts";
import { INTERESTS } from "../automation-text.ts";
import { automations } from "../db/schema/automations.ts";
import { LOOKUP_KINDS, LOOKUP_STATUSES, type LookupSourceRow, lookupSources } from "../db/schema/lookup.ts";
import { boards } from "../db/schema/work.ts";
import { instantlyVerify } from "../lookup/instantly.ts";
import { lookUp } from "../lookup/run.ts";
import { LookupRefused, type LookupRuntime } from "../lookup/types.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound, unavailable } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";

const Id = z.uuid();
const UI_ONLY = "Add and change sender lookups in Tuesday: Settings → Email.";
export const NO_LOOKUP_KEY = "Sender lookups need TUESDAY_SECRET_KEY on the server.";

const SourceSchema = z.object({
  id: z.string(), kind: z.enum(LOOKUP_KINDS), name: z.string(), url: z.string().nullable(),
  status: z.enum(LOOKUP_STATUSES), lastError: z.string().nullable(), createdAt: z.string(),
});
export const LookupResultSchema = z.object({
  found: z.boolean(), firstName: z.string(), lastName: z.string(), name: z.string(), company: z.string(), title: z.string(), website: z.string(),
  phone: z.string(), linkedin: z.string(), campaign: z.string(), interest: z.enum([...INTERESTS, ""]), fields: z.record(z.string(), z.string()),
  repliedAt: z.string().optional(),
});

const Name = z.string().trim().min(1).max(100);
const Key = z.string().trim().min(1).max(500);
const Url = z.string().trim().min(1).max(2000);

function runtime(ctx: ActionContext): LookupRuntime {
  if (!ctx.lookups) throw unavailable(NO_LOOKUP_KEY);
  return ctx.lookups;
}

/** The source without its secret. */
const present = (s: LookupSourceRow) => ({ id: s.id, kind: s.kind, name: s.name, url: s.url, status: s.status, lastError: s.lastError, createdAt: s.createdAt.toISOString() });

export async function loadLookupSource(ctx: Pick<ActionContext, "tx" | "own">, sourceId: string): Promise<LookupSourceRow> {
  const [row] = await ctx.tx.select().from(lookupSources).where(and(ctx.own(lookupSources), eq(lookupSources.id, sourceId)));
  if (!row) throw notFound("Lookup");
  return row;
}

/** https only and no credentials in the address: the same rules a webhook URL has. */
function checkUrl(raw: string): string {
  const url = URL.parse(raw);
  if (!url || url.protocol !== "https:") throw invalid("The lookup URL must start with https://", { field: "url" });
  if (url.username || url.password) throw invalid("The lookup URL can't include a user name or password.", { field: "url" });
  return url.href;
}

/** A refused key is the admin's to fix (invalid, on the key field); anything else is Instantly's. */
async function checkKey(rt: LookupRuntime, key: string): Promise<void> {
  try {
    await instantlyVerify(rt.fetch, key);
  } catch (err) {
    if (err instanceof LookupRefused) throw invalid(err.reason, { field: "apiKey" });
    throw unavailable("Couldn't reach Instantly. Try again in a minute.");
  }
}

/** The email rules that look senders up in each source, by name and oldest first: Settings → Email names them before a source is removed. */
async function rulesBySource(ctx: Pick<ActionContext, "tx" | "own">): Promise<Map<string, string[]>> {
  const rows = await ctx.tx
    .select({ sourceId: sql<string | null>`${automations.trigger}->'lookup'->>'sourceId'`, name: automations.name, board: boards.name })
    .from(automations)
    .innerJoin(boards, and(eq(boards.id, automations.boardId), ctx.own(boards)))
    .where(and(ctx.own(automations), sql`${automations.trigger}->>'type' = 'email_from_unknown'`))
    .orderBy(asc(automations.createdAt), asc(automations.id));
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (r.sourceId) out.set(r.sourceId, [...(out.get(r.sourceId) ?? []), r.name || `A rule on ${r.board}`]);
  }
  return out;
}

export const lookupSourcesList = defineAction({
  name: "lookupSources.list",
  description: "The team's sender lookups (Settings → Email): where email rules ask who a sender is, each with the names of the rules that use it. available is false when the server has no TUESDAY_SECRET_KEY. Never returns a key or signing secret.",
  input: z.object({}),
  output: z.object({ available: z.boolean(), sources: z.array(SourceSchema.extend({ rules: z.array(z.string()) })) }),
  kind: "read",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx) {
    if (!ctx.lookups) return { available: false, sources: [] };
    const rows = await ctx.tx.select().from(lookupSources).where(ctx.own(lookupSources)).orderBy(asc(lookupSources.createdAt));
    const rules = await rulesBySource(ctx);
    return { available: true, sources: rows.map((s) => ({ ...present(s), rules: rules.get(s.id) ?? [] })) };
  },
});

export const lookupSourcesConnect = defineAction({
  name: "lookupSources.connect",
  description: "Add a sender lookup. kind instantly takes apiKey (an Instantly API key with leads:read, and campaigns:read for campaign names), checked before it is saved. kind url takes an https url that answers who a sender is; Tuesday makes a signing secret for its requests and returns it once, as signingSecret.",
  input: z.object({ kind: z.enum(LOOKUP_KINDS), name: Name, apiKey: Key.optional(), url: Url.optional() }),
  output: z.object({ source: SourceSchema, signingSecret: z.string().nullable() }),
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const rt = runtime(ctx);
    let secret: string;
    let url: string | null = null;
    let signingSecret: string | null = null;
    if (input.kind === "instantly") {
      if (!input.apiKey) throw invalid("Paste an Instantly API key.", { field: "apiKey" });
      await checkKey(rt, input.apiKey);
      secret = input.apiKey;
    } else {
      if (!input.url) throw invalid("Enter the URL Tuesday should ask.", { field: "url" });
      url = checkUrl(input.url);
      secret = signingSecret = randomBytes(24).toString("base64url");
    }
    const [row] = await ctx.tx.insert(lookupSources).values({
      accountId: ctx.accountId, kind: input.kind, name: input.name, url, secret: encryptSecret(secret, rt.secret), createdBy: ctx.actor.userId,
    }).returning();
    return { source: present(row!), signingSecret };
  },
});

export const lookupSourcesUpdate = defineAction({
  name: "lookupSources.update",
  description: "Rename a sender lookup, replace an Instantly lookup's apiKey (checked first), or change a URL lookup's url. A new key or url makes the lookup active again.",
  input: z.object({ sourceId: Id, name: Name.optional(), apiKey: Key.optional(), url: Url.optional() }),
  output: SourceSchema,
  kind: "write",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const rt = runtime(ctx);
    const row = await loadLookupSource(ctx, input.sourceId);
    const set: Partial<typeof lookupSources.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.apiKey !== undefined) {
      if (row.kind !== "instantly") throw invalid("Only an Instantly lookup has an API key.", { field: "apiKey" });
      await checkKey(rt, input.apiKey);
      Object.assign(set, { secret: encryptSecret(input.apiKey, rt.secret), status: "active", lastError: null });
    }
    if (input.url !== undefined) {
      if (row.kind !== "url") throw invalid("Only a URL lookup has a URL.", { field: "url" });
      Object.assign(set, { url: checkUrl(input.url), status: "active", lastError: null });
    }
    if (Object.keys(set).length === 0) return present(row);
    const [updated] = await ctx.tx.update(lookupSources).set(set).where(and(ctx.own(lookupSources), eq(lookupSources.id, row.id))).returning();
    return present(updated!);
  },
});

export const lookupSourcesDisconnect = defineAction({
  name: "lookupSources.disconnect",
  description: "Remove a sender lookup and delete its key. Rules that use it stop with \"Needs fixing\" until they get another lookup. This can't be undone. Ask the user to confirm first.",
  input: z.object({ sourceId: Id }),
  output: z.object({ disconnected: z.literal(true) }),
  kind: "destructive",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const row = await loadLookupSource(ctx, input.sourceId);
    await ctx.tx.delete(lookupSources).where(and(ctx.own(lookupSources), eq(lookupSources.id, row.id)));
    return { disconnected: true as const };
  },
});

export const lookupSourcesTest = defineAction({
  name: "lookupSources.test",
  description: "Ask a sender lookup about one email address and return what it answers, to check the key or URL and the fields it returns.",
  input: z.object({ sourceId: Id, email: z.email().max(254) }),
  output: z.object({ result: LookupResultSchema }),
  kind: "read",
  role: "admin",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const rt = runtime(ctx);
    const row = await loadLookupSource(ctx, input.sourceId);
    try {
      return { result: await lookUp(rt, row, { email: input.email, name: "", subject: "", mailbox: "", board: { id: "", name: "" } }) };
    } catch (err) {
      if (err instanceof LookupRefused) throw invalid(err.reason);
      throw unavailable(`Couldn't reach ${row.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  },
});
