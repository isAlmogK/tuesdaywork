import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { generateToken } from "../auth/tokens.ts";
import { apiTokens } from "../db/schema/tokens.ts";
import { defineAction } from "../runtime/define.ts";
import { TuesdayError, invalid, notFound } from "../runtime/errors.ts";

const Id = z.uuid();

// A token outlives the OAuth grant or token that minted it, so agents must never create, list or revoke them.
const UI_ONLY = "Manage tokens in Tuesday's Settings → Connected apps.";

export const TokenSchema = z.object({
  id: z.string(), userId: z.string(), name: z.string(), prefix: z.string(),
  lastUsedAt: z.string().nullable(), revokedAt: z.string().nullable(), createdAt: z.string(),
});

const toToken = (r: typeof apiTokens.$inferSelect) => ({
  id: r.id, userId: r.userId, name: r.name, prefix: r.prefix,
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null, revokedAt: r.revokedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
});

export const tokensCreate = defineAction({
  name: "tokens.create",
  description: "Create a personal API token (tue_...) for the CLI, Claude Code or REST. The token is shown only once, so store it right away.",
  input: z.object({ name: z.string().min(1).max(100) }),
  output: TokenSchema.extend({ token: z.string() }),
  kind: "write",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const { token, prefix, tokenHash } = generateToken();
    const [row] = await ctx.tx.insert(apiTokens)
      .values({ accountId: ctx.accountId, userId: ctx.actor.userId, name: input.name, tokenHash, prefix }).returning();
    await ctx.log({ action: "tokens.create", targetType: "token", targetId: row!.id, after: { name: row!.name, prefix } });
    ctx.emit("token.created", { tokenId: row!.id });
    return { ...toToken(row!), token };
  },
});

export const tokensList = defineAction({
  name: "tokens.list",
  description: "List your personal API tokens (name, prefix, last used, revoked). Admins can pass all: true to see everyone's.",
  input: z.object({ all: z.boolean().default(false) }),
  output: z.object({ tokens: z.array(TokenSchema) }),
  kind: "read",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    if (input.all && ctx.actor.role !== "admin") throw new TuesdayError("forbidden", "Only admins can list everyone's tokens (all: true)");
    const rows = await ctx.tx.select().from(apiTokens)
      .where(and(ctx.own(apiTokens), input.all ? undefined : eq(apiTokens.userId, ctx.actor.userId)))
      .orderBy(desc(apiTokens.createdAt));
    return { tokens: rows.map(toToken) };
  },
});

export const tokensRevoke = defineAction({
  name: "tokens.revoke",
  description: "Revoke a personal API token so it stops working. You can revoke your own tokens; admins can revoke any token. This can't be undone. Ask the user to confirm first.",
  input: z.object({ tokenId: Id }),
  output: TokenSchema,
  kind: "destructive",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const [row] = await ctx.tx.select().from(apiTokens).where(and(ctx.own(apiTokens), eq(apiTokens.id, input.tokenId)));
    // Members never see other people's tokens, so those are "not found" rather than "forbidden".
    if (!row || (row.userId !== ctx.actor.userId && ctx.actor.role !== "admin")) throw notFound("Token");
    if (row.revokedAt) return toToken(row);
    const [updated] = await ctx.tx.update(apiTokens).set({ revokedAt: new Date() })
      .where(and(ctx.own(apiTokens), eq(apiTokens.id, row.id))).returning();
    await ctx.log({ action: "tokens.revoke", targetType: "token", targetId: row.id, before: { revokedAt: null }, after: { revokedAt: updated!.revokedAt!.toISOString() } });
    ctx.emit("token.revoked", { tokenId: row.id });
    return toToken(updated!);
  },
});

export const tokensRemove = defineAction({
  name: "tokens.remove",
  description: "Remove a revoked personal API token from the list. You can remove your own; admins can remove any. A token still in use must be revoked first. This can't be undone. Ask the user to confirm first.",
  input: z.object({ tokenId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const [row] = await ctx.tx.select().from(apiTokens).where(and(ctx.own(apiTokens), eq(apiTokens.id, input.tokenId)));
    // As with revoke, other people's tokens are "not found" for a member.
    if (!row || (row.userId !== ctx.actor.userId && ctx.actor.role !== "admin")) throw notFound("Token");
    if (!row.revokedAt) throw invalid("Revoke this token first.");
    await ctx.tx.delete(apiTokens).where(and(ctx.own(apiTokens), eq(apiTokens.id, row.id)));
    await ctx.log({ action: "tokens.remove", targetType: "token", targetId: row.id, before: { name: row.name, prefix: row.prefix, revokedAt: row.revokedAt.toISOString() } });
    return { deleted: true as const };
  },
});
