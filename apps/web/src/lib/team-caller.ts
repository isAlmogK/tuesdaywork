import { roleFromMemberRole, type Via } from "@tuesday/core";
import type { Caller } from "./core";

/** The caller for one of the user's teams, with the role they hold there; null when they aren't a member. */
export function teamCaller(userId: string, teamId: string, memberRole: string | null, via: Via = "ui"): Caller | null {
  if (!memberRole) return null;
  return { accountId: teamId, actor: { userId, role: roleFromMemberRole(memberRole), via } };
}

/** Better Auth's member role ("owner", "admin", "member", or several joined by commas) includes owner. */
export const isOwnerRole = (memberRole: string | null): boolean =>
  !!memberRole && memberRole.split(",").map((r) => r.trim()).includes("owner");

/** It includes owner or admin: the people who choose a team's plan. */
export const isLeadRole = (memberRole: string | null): boolean =>
  !!memberRole && memberRole.split(",").map((r) => r.trim()).some((r) => r === "owner" || r === "admin");
