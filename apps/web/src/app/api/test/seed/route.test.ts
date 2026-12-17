import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const core = vi.hoisted(() => ({ getCaller: vi.fn(), call: vi.fn() }));
vi.mock("@/lib/core", () => core);

const { POST } = await import("./route");

const caller = { accountId: "acc", actor: { userId: "u", role: "member", via: "ui" } };
const request = (body: unknown) =>
  new NextRequest("http://localhost:3100/api/test/seed", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

let inFlight = 0;
let maxInFlight = 0;

beforeEach(() => {
  inFlight = 0;
  maxInFlight = 0;
  core.getCaller.mockResolvedValue(caller);
  core.call.mockImplementation(async (_caller, _name, input: { name: string }) => {
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    await Promise.resolve();
    inFlight--;
    return { id: input.name };
  });
});

afterEach(() => {
  vi.clearAllMocks();
  process.env.TUESDAY_E2E = "1";
});

test("creates the items one at a time, in order, through items.create", async () => {
  const res = await POST(request({ boardId: "board-1", count: 3 }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ created: 3 });
  expect(core.call.mock.calls).toEqual([
    [caller, "items.create", { boardId: "board-1", name: "Seeded item 1" }],
    [caller, "items.create", { boardId: "board-1", name: "Seeded item 2" }],
    [caller, "items.create", { boardId: "board-1", name: "Seeded item 3" }],
  ]);
  expect(maxInFlight).toBe(1);
});

test("caps the count at 10,000 and treats a missing or negative count as 0", async () => {
  expect(await (await POST(request({ boardId: "b", count: -5 }))).json()).toEqual({ created: 0 });
  expect(await (await POST(request({ boardId: "b" }))).json()).toEqual({ created: 0 });
  expect(core.call).not.toHaveBeenCalled();
  expect(await (await POST(request({ boardId: "b", count: 10_001 }))).json()).toEqual({ created: 10_000 });
  expect(core.call).toHaveBeenCalledTimes(10_000);
});

test("is a 401 without a signed-in caller", async () => {
  core.getCaller.mockResolvedValue(null);
  const res = await POST(request({ boardId: "b", count: 1 }));
  expect(res.status).toBe(401);
  expect(core.call).not.toHaveBeenCalled();
});

test("is a 404 unless TUESDAY_E2E=1", async () => {
  delete process.env.TUESDAY_E2E;
  const res = await POST(request({ boardId: "b", count: 1 }));
  expect(res.status).toBe(404);
  expect(await res.text()).toBe("");
  expect(core.getCaller).not.toHaveBeenCalled();
});
