import { expect, test } from "vitest";
import { isOnlyOwner, leaveTarget, otherTeams, teamSettingsHref } from "./team-menu-items";

const teams = [
  { id: "t1", name: "Northwind" },
  { id: "t2", name: "acme" },
  { id: "t3", name: "Bright Co" },
];

test("the other teams leave out the current one and sort by name, ignoring case", () => {
  expect(otherTeams(teams, "t1").map((t) => t.name)).toEqual(["acme", "Bright Co"]);
  expect(otherTeams(teams, "t2").map((t) => t.name)).toEqual(["Bright Co", "Northwind"]);
  expect(otherTeams([teams[0]!], "t1")).toEqual([]);
});

test("Settings opens Team for admins and Members for members", () => {
  expect(teamSettingsHref("admin")).toBe("/settings/team");
  expect(teamSettingsHref("member")).toBe("/settings/members");
});

test("after leaving, the next team opens, or onboarding when there is none", () => {
  expect(leaveTarget(teams, "t1")).toEqual({ kind: "team", id: "t2" });
  expect(leaveTarget([teams[0]!], "t1")).toEqual({ kind: "onboarding" });
});

test("only the team's one owner is kept from leaving", () => {
  expect(isOnlyOwner(["u1"], "u1")).toBe(true);
  expect(isOnlyOwner(["u1", "u2"], "u1")).toBe(false);
  expect(isOnlyOwner(["u2"], "u1")).toBe(false);
  expect(isOnlyOwner([], "u1")).toBe(false);
});
