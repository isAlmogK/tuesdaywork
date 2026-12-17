import { eq } from "drizzle-orm";
import { z } from "zod";
import { member, user } from "../db/schema/auth.ts";
import { defineAction } from "../runtime/define.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import type { ActionContext } from "../runtime/types.ts";

export const MemberSchema = z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["admin", "member"]) });

// The member table is managed by Better Auth and has no row-level security, so filter by account explicitly.
export async function listMembers(ctx: ActionContext) {
  const rows = await ctx.tx
    .select({ userId: user.id, name: user.name, email: user.email, role: member.role })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, ctx.accountId));
  return rows.map((r) => ({ ...r, role: roleFromMemberRole(r.role) }));
}

export async function memberIds(ctx: ActionContext): Promise<Set<string>> {
  return new Set((await listMembers(ctx)).map((m) => m.userId));
}

export const membersList = defineAction({
  name: "members.list",
  description: "List the people in this account, with their user IDs (used by People columns).",
  input: z.object({}),
  output: z.object({ members: z.array(MemberSchema) }),
  kind: "read",
  role: "member",
  async run(ctx) {
    return { members: await listMembers(ctx) };
  },
});
