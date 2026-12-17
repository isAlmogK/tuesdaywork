import { TuesdayError } from "@tuesday/core/errors";
import { beforeEach, expect, test, vi } from "vitest";
import { call } from "@/lib/core";
import { currentCaller } from "@/lib/session";
import { callerForTeam } from "@/lib/teams";
import { uiCallAll, uiCallAs } from "./ui-call";

vi.mock("@/lib/core", () => ({ call: vi.fn() }));
vi.mock("@/lib/session", () => ({ currentCaller: vi.fn() }));
vi.mock("@/lib/teams", () => ({ callerForTeam: vi.fn(), teamCallers: vi.fn(async () => []) }));

// The active team is t1 (admin); the rows written below belong to t2, where the user is a member.
const active = { accountId: "t1", actor: { userId: "u1", role: "admin" as const, via: "ui" as const } };
const inT2 = { accountId: "t2", actor: { userId: "u1", role: "member" as const, via: "ui" as const } };

beforeEach(() => {
  vi.mocked(call).mockReset();
  vi.mocked(currentCaller).mockReset().mockResolvedValue(active);
  vi.mocked(callerForTeam).mockReset();
});

test("no session: unauthorized, and no team lookup or call", async () => {
  vi.mocked(currentCaller).mockResolvedValue(null);
  expect(await uiCallAs("t2", "myWork.get", {})).toMatchObject({ ok: false, code: "unauthorized" });
  expect(callerForTeam).not.toHaveBeenCalled();
  expect(call).not.toHaveBeenCalled();
});

test("a team the user isn't a member of is not_found, and the action never runs", async () => {
  vi.mocked(callerForTeam).mockResolvedValue(null);
  expect(await uiCallAs("t9", "myWork.get", {})).toMatchObject({ ok: false, code: "not_found" });
  expect(callerForTeam).toHaveBeenCalledWith("t9");
  expect(call).not.toHaveBeenCalled();
});

test("a member runs as that team's caller, with that team's role, not the active team's", async () => {
  vi.mocked(callerForTeam).mockResolvedValue(inT2);
  vi.mocked(call).mockResolvedValue({ ok: "data" } as never);
  expect(await uiCallAs("t2", "myWork.get", {})).toEqual({ ok: true, data: { ok: "data" } });
  expect(callerForTeam).toHaveBeenCalledWith("t2");
  expect(call).toHaveBeenCalledWith(inT2, "myWork.get", {});
});

test("an action that throws comes back as a failed Result", async () => {
  vi.mocked(callerForTeam).mockResolvedValue(inT2);
  vi.mocked(call).mockRejectedValue(new TuesdayError("forbidden", "Only admins can do that"));
  expect(await uiCallAs("t2", "myWork.get", {})).toEqual({ ok: false, code: "forbidden", message: "Only admins can do that" });
});

test("a locked team's refusal reaches the UI as plan_required with core's sentence", async () => {
  const message = "This team's trial has ended. An admin can choose a plan at https://tuesday.test/plan.";
  vi.mocked(callerForTeam).mockResolvedValue(inT2);
  vi.mocked(call).mockRejectedValue(new TuesdayError("plan_required", message));
  expect(await uiCallAs("t2", "items.update", {} as never)).toEqual({ ok: false, code: "plan_required", message });
});

test("uiCallAll without a session returns no teams", async () => {
  vi.mocked(currentCaller).mockResolvedValue(null);
  expect(await uiCallAll("myWork.get", {})).toEqual([]);
  expect(call).not.toHaveBeenCalled();
});
