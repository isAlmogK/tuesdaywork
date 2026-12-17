import { eq } from "drizzle-orm";
import { z } from "zod";
import { user } from "../db/schema/auth.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";

const ProfileSchema = z.object({ id: z.string(), name: z.string(), email: z.string() });

// The user table is managed by Better Auth and has no row-level security, so filter by the caller's own id.
// tuesday_app may update only its name column (drizzle/0032_profile_name_grant.sql).

export const profileGet = defineAction({
  name: "profile.get",
  description: "The caller's own profile: user ID, name and email.",
  input: z.object({}),
  output: ProfileSchema,
  kind: "read",
  role: "member",
  async run(ctx) {
    const [row] = await ctx.tx.select({ id: user.id, name: user.name, email: user.email }).from(user)
      .where(eq(user.id, ctx.actor.userId));
    if (!row) throw notFound("Profile");
    return row;
  },
});

export const profileRename = defineAction({
  name: "profile.rename",
  description: "Change the caller's own name, shown on updates, in member lists and in the sidebar in every team. 1 to 100 characters.",
  // Trimmed, so the 100-character limit agents see in the schema is the one that applies.
  input: z.object({ name: z.string().trim().max(100) }),
  output: ProfileSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    if (!input.name) throw invalid("Give yourself a name.");
    const [row] = await ctx.tx.update(user).set({ name: input.name }).where(eq(user.id, ctx.actor.userId))
      .returning({ id: user.id, name: user.name, email: user.email });
    if (!row) throw notFound("Profile");
    // No activity entry: activity.target_id is a uuid and user ids aren't.
    return row;
  },
});
