import { expect, it } from "vitest";
import { isLeadRole, isOwnerRole, teamCaller } from "./team-caller";

it("builds a caller with that team's role", () => {
  expect(teamCaller("u1", "t1", "owner")).toEqual({ accountId: "t1", actor: { userId: "u1", role: "admin", via: "ui" } });
  expect(teamCaller("u1", "t1", "member")?.actor.role).toBe("member");
});
it("no membership, no caller", () => {
  expect(teamCaller("u1", "t1", null)).toBeNull();
});
it("an owner is named in the role, alone or with others", () => {
  expect(isOwnerRole("owner")).toBe(true);
  expect(isOwnerRole("admin, owner")).toBe(true);
  expect(isOwnerRole("admin")).toBe(false);
  expect(isOwnerRole("member")).toBe(false);
  expect(isOwnerRole(null)).toBe(false);
  expect(isLeadRole("admin")).toBe(true);
  expect(isLeadRole("member,owner")).toBe(true);
  expect(isLeadRole("member")).toBe(false);
});
