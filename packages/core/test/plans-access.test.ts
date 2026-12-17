import { describe, expect, it } from "vitest";
import { isWorking, teamAccess } from "../src/plans/access.ts";
import { plansFromEnv } from "../src/plans/plans.ts";

const at = (iso: string) => new Date(iso);

describe("teamAccess", () => {
  const trial = { status: "trial", plan: null, trialEndsAt: at("2027-01-15T10:00:00Z"), paidUntil: null } as const;

  it("works until the trial's last moment and locks at its end", () => {
    expect(teamAccess(trial, at("2027-01-15T09:59:59.999Z")).state).toBe("full");
    expect(teamAccess(trial, at("2027-01-15T10:00:00Z"))).toEqual({
      state: "locked", endsAt: trial.trialEndsAt, lockedAt: trial.trialEndsAt, deleteAt: at("2027-04-15T10:00:00Z"),
    });
  });

  it("gives a running trial its end, lock and deletion dates", () => {
    expect(teamAccess(trial, at("2027-01-01T00:00:00Z"))).toEqual({
      state: "full", endsAt: trial.trialEndsAt, lockedAt: trial.trialEndsAt, deleteAt: at("2027-04-15T10:00:00Z"),
    });
  });

  const paid = { status: "active", plan: "team", trialEndsAt: null, paidUntil: at("2027-01-01T00:00:00Z") } as const;

  it.each([
    ["2026-12-31T23:59:59.999Z", "full"], ["2027-01-01T00:00:00Z", "grace"], ["2027-01-14T23:59:59.999Z", "grace"],
    ["2027-01-15T00:00:00Z", "read_only"], ["2027-04-14T23:59:59.999Z", "read_only"], ["2027-04-15T00:00:00Z", "locked"],
  ])("a paid team at %s is %s", (now, state) => expect(teamAccess(paid, at(now)).state).toBe(state));

  it("dates a paid team: stops working after grace, locks after read-only, deleted 90 days later", () => {
    expect(teamAccess(paid, at("2026-06-01T00:00:00Z"))).toEqual({
      state: "full", endsAt: at("2027-01-15T00:00:00Z"), lockedAt: at("2027-04-15T00:00:00Z"), deleteAt: at("2027-07-14T00:00:00Z"),
    });
  });

  it("never locks free_forever, and locks a team with no row without ever deleting it", () => {
    expect(teamAccess({ ...trial, status: "free_forever" }, at("2099-01-01T00:00:00Z"))).toEqual({ state: "full", endsAt: null, lockedAt: null, deleteAt: null });
    expect(teamAccess(undefined, at("2027-01-01T00:00:00Z"))).toEqual({ state: "locked", endsAt: null, lockedAt: null, deleteAt: null });
  });

  it("isWorking is true for full and grace only", () => {
    expect(isWorking(teamAccess(paid, at("2026-12-31T00:00:00Z")))).toBe(true);
    expect(isWorking(teamAccess(paid, at("2027-01-02T00:00:00Z")))).toBe(true);
    expect(isWorking(teamAccess(paid, at("2027-02-01T00:00:00Z")))).toBe(false);
    expect(isWorking(teamAccess(paid, at("2027-05-01T00:00:00Z")))).toBe(false);
  });
});

describe("plansFromEnv", () => {
  it("is off when unset, empty or off, cloud for cloud, and refuses anything else", () => {
    expect(plansFromEnv({})).toBe("off");
    expect(plansFromEnv({ TUESDAY_PLANS: "" })).toBe("off");
    expect(plansFromEnv({ TUESDAY_PLANS: "off" })).toBe("off");
    expect(plansFromEnv({ TUESDAY_PLANS: "cloud" })).toBe("cloud");
    expect(() => plansFromEnv({ TUESDAY_PLANS: "on" })).toThrow(/TUESDAY_PLANS/);
  });
});
