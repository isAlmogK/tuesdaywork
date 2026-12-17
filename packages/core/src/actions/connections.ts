import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { oauthClient, oauthConsent } from "../db/schema/auth.ts";
import { oauthAppUsage } from "../db/schema/connections.ts";
import { defineAction } from "../runtime/define.ts";
import { TuesdayError } from "../runtime/errors.ts";

// An app must not see or cut off the user's other apps, so only a person in the web app runs these.
const UI_ONLY = "Manage connected apps in Tuesday's Settings → Connected apps.";

export const ConnectedAppSchema = z.object({
  clientId: z.string(), name: z.string().nullable(), icon: z.string().nullable(), userId: z.string(),
  connectedAt: z.string(), lastUsedAt: z.string().nullable(),
});

const gone = () => new TuesdayError("not_found", "This app is no longer connected.");

export const connectionsList = defineAction({
  name: "connections.list",
  description: "List the AI apps connected to Tuesday through OAuth (name, when connected, last used). Admins can pass all: true to see everyone's.",
  input: z.object({ all: z.boolean().default(false) }),
  output: z.object({ apps: z.array(ConnectedAppSchema) }),
  kind: "read",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    if (input.all && ctx.actor.role !== "admin") throw new TuesdayError("forbidden", "Only admins can list everyone's apps (all: true)");
    const rows = await ctx.tx
      .select({
        clientId: oauthConsent.clientId, userId: oauthConsent.userId, connectedAt: oauthConsent.createdAt,
        name: oauthClient.name, icon: oauthClient.icon, lastUsedAt: oauthAppUsage.lastUsedAt,
      })
      .from(oauthConsent)
      .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .leftJoin(oauthAppUsage, and(
        ctx.own(oauthAppUsage),
        eq(oauthAppUsage.userId, oauthConsent.userId),
        eq(oauthAppUsage.clientId, oauthConsent.clientId),
      ))
      .where(and(
        ctx.own({ accountId: oauthConsent.referenceId }),
        isNotNull(oauthConsent.userId),
        input.all ? undefined : eq(oauthConsent.userId, ctx.actor.userId),
      ))
      .orderBy(desc(oauthConsent.createdAt));
    return {
      apps: rows.map((r) => ({
        clientId: r.clientId, name: r.name ?? null, icon: r.icon ?? null, userId: r.userId!,
        connectedAt: r.connectedAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      })),
    };
  },
});

export const connectionsDisconnect = defineAction({
  name: "connections.disconnect",
  description: "Disconnects an AI app from this team so it can no longer act as this user here. You can disconnect your own apps; admins can disconnect anyone's. Ask the user to confirm first.",
  input: z.object({ clientId: z.string().min(1), userId: z.string().min(1).optional() }),
  output: z.object({ clientId: z.string(), userId: z.string() }),
  kind: "destructive",
  role: "member",
  uiOnly: UI_ONLY,
  async run(ctx, input) {
    const userId = input.userId ?? ctx.actor.userId;
    // Members never see other people's apps, so those are "not found" rather than "forbidden".
    if (userId !== ctx.actor.userId && ctx.actor.role !== "admin") throw gone();
    const removed = await ctx.tx.delete(oauthConsent)
      .where(and(ctx.own({ accountId: oauthConsent.referenceId }), eq(oauthConsent.clientId, input.clientId), eq(oauthConsent.userId, userId)))
      .returning({ id: oauthConsent.id });
    if (removed.length === 0) throw gone();
    // A grant has a consent row per team; its tokens end only when no team is left (drizzle/0038).
    await ctx.tx.execute(sql`select tuesday_end_oauth_grant_if_unused(${input.clientId}, ${userId})`);
    await ctx.tx.delete(oauthAppUsage)
      .where(and(ctx.own(oauthAppUsage), eq(oauthAppUsage.clientId, input.clientId), eq(oauthAppUsage.userId, userId)));
    // No ctx.log: activity.target_id is a uuid and OAuth client ids are not. Disconnect can't be undone anyway.
    ctx.emit("connection.disconnected", { clientId: input.clientId, userId });
    return { clientId: input.clientId, userId };
  },
});
