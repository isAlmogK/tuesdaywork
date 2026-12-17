import { beforeEach, expect, test, vi } from "vitest";

// redirect() throws in Next; the message carries where it was going.
const state = vi.hoisted(() => ({ plans: "cloud" as "off" | "cloud", caller: null as unknown, session: null as unknown, plan: null as unknown }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-tuesday-path": "/boards/b1" }) }));
vi.mock("./core", () => ({
  get plans() { return state.plans; },
  auth: { api: { getSession: async () => state.session } },
  getCaller: async () => state.caller,
  call: vi.fn(async () => state.plan),
}));

const { call } = await import("./core");
const { currentPlan, requireCaller } = await import("./session");

const caller = { accountId: "t1", actor: { userId: "u1", role: "admin", via: "ui" } };

beforeEach(() => {
  state.plans = "cloud";
  state.caller = caller;
  state.session = { user: { id: "u1" } };
  state.plan = { state: "full" };
  vi.mocked(call).mockClear();
});

test("a working team gets its caller; the plan is read with plan.get", async () => {
  await expect(requireCaller()).resolves.toBe(caller);
  expect(call).toHaveBeenCalledWith(caller, "plan.get", {});
});

test("a locked team goes to /plan; grace and read-only stay", async () => {
  state.plan = { state: "locked" };
  await expect(requireCaller()).rejects.toThrow("redirect:/plan");
  for (const s of ["grace", "read_only"]) {
    state.plan = { state: s };
    await expect(requireCaller()).resolves.toBe(caller);
  }
});

test("with plans off nothing about plans runs", async () => {
  state.plans = "off";
  state.plan = { state: "locked" };
  await expect(requireCaller()).resolves.toBe(caller);
  await expect(currentPlan()).resolves.toBeNull();
  expect(call).not.toHaveBeenCalled();
});

test("no active team goes to onboarding and no session to sign-in, without asking for a plan", async () => {
  state.caller = null;
  await expect(requireCaller()).rejects.toThrow("redirect:/onboarding?next=%2Fboards%2Fb1");
  state.session = null;
  await expect(requireCaller()).rejects.toThrow("redirect:/sign-in");
  expect(call).not.toHaveBeenCalled();
});
