import { eq } from "drizzle-orm";
import { z } from "zod";
import { organization } from "../db/schema/auth.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";

const TeamSchema = z.object({ id: z.string(), name: z.string() });

// The organization table is managed by Better Auth and has no row-level security, so filter by account explicitly.
// tuesday_app may update only its name column (drizzle/0027_team_name_grant.sql).

export const teamGet = defineAction({
  name: "team.get",
  description: "The caller's team (Tuesday account): its ID and name.",
  input: z.object({}),
  output: TeamSchema,
  kind: "read",
  role: "member",
  async run(ctx) {
    const [row] = await ctx.tx.select({ id: organization.id, name: organization.name }).from(organization)
      .where(eq(organization.id, ctx.accountId));
    if (!row) throw notFound("Team");
    return row;
  },
});

export const teamRename = defineAction({
  name: "team.rename",
  description: "Rename the caller's team. The name shows in the sidebar, invitation emails and the team picker. 1 to 100 characters.",
  // Trimmed, so the 100-character limit agents see in the schema is the one that applies.
  input: z.object({ name: z.string().trim().max(100) }),
  output: TeamSchema,
  kind: "write",
  role: "admin",
  async run(ctx, input) {
    const name = input.name;
    if (!name) throw invalid("Give the team a name.");
    const [row] = await ctx.tx.update(organization).set({ name }).where(eq(organization.id, ctx.accountId))
      .returning({ id: organization.id, name: organization.name });
    if (!row) throw notFound("Team");
    // No activity entry: activity.target_id is a uuid and accounts are not.
    return row;
  },
});
