import type { Role } from "./types.ts";

export const roleRank: Record<Role, number> = { member: 0, admin: 1 };

export function roleFromMemberRole(role: string): Role {
  return role === "owner" || role === "admin" ? "admin" : "member";
}
