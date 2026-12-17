import { type ActionInfo, describeActions } from "@tuesday/core";
import { TuesdayError } from "@tuesday/core/errors";
import { expect, test } from "vitest";
import { createRestHandler } from "../src/actions.ts";
import { STATUS } from "../src/errors.ts";

interface Caller { userId: string }

const infos: ActionInfo[] = [
  { name: "items.get", description: "Get one item with its subitems.", kind: "read", role: "member", inputSchema: { type: "object", properties: { itemId: { type: "string" } }, required: ["itemId"] }, outputSchema: { type: "object" } },
];

function setup(call: (caller: Caller, name: string, input: unknown) => Promise<unknown> = async (_c, name, input) => ({ name, input })) {
  const calls: { caller: Caller; name: string; input: unknown }[] = [];
  const handler = createRestHandler<Caller>({
    authenticate: async (req) => (req.headers.get("authorization") === "Bearer good" ? { userId: "u1" } : null),
    call: async (caller, name, input) => {
      calls.push({ caller, name, input });
      return call(caller, name, input);
    },
    describe: () => infos,
  });
  return { handler, calls };
}

const post = (path: string, body?: string, token = "good") =>
  new Request(`http://localhost:3000${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body });

test("GET /api/v1/actions lists every action with its schemas", async () => {
  const { handler } = setup();
  const res = await handler(new Request("http://localhost:3000/api/v1/actions"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ actions: infos });
});

test("GET /api/v1/actions, wired to describeActions as the web app does, doesn't list tokens.*", async () => {
  const handler = createRestHandler<Caller>({ authenticate: async () => null, call: async () => ({}), describe: describeActions });
  const { actions } = (await (await handler(new Request("http://localhost:3000/api/v1/actions"))).json()) as { actions: ActionInfo[] };
  expect(actions.length).toBe(describeActions().length);
  expect(actions.map((a) => a.name)).toContain("items.update");
  expect(actions.filter((a) => a.name.startsWith("tokens."))).toEqual([]);
});

test("a forbidden action is 403 with the action's message", async () => {
  const { handler } = setup(async () => {
    throw new TuesdayError("forbidden", "Manage tokens in Tuesday's Settings → Connected apps.");
  });
  const res = await handler(post("/api/v1/actions/tokens.create", JSON.stringify({ name: "x" })));
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: { code: "forbidden", message: "Manage tokens in Tuesday's Settings → Connected apps.", details: null } });
});

test("POST /api/v1/actions/{name} runs the action for the authenticated caller", async () => {
  const { handler, calls } = setup(async () => ({ id: "i1", name: "Write spec" }));
  const res = await handler(post("/api/v1/actions/items.get", JSON.stringify({ itemId: "i1" })));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ id: "i1", name: "Write spec" });
  expect(calls).toEqual([{ caller: { userId: "u1" }, name: "items.get", input: { itemId: "i1" } }]);
});

test("an empty body is an empty input", async () => {
  const { handler, calls } = setup();
  await handler(post("/api/v1/actions/workspaces.list"));
  expect(calls[0]?.input).toEqual({});
});

test("a missing or bad token is 401 with a Bearer challenge", async () => {
  const { handler, calls } = setup();
  const res = await handler(post("/api/v1/actions/items.get", "{}", "bad"));
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/);
  expect(calls).toEqual([]);
});

test("a body that is not JSON is 422 invalid", async () => {
  const { handler } = setup();
  const res = await handler(post("/api/v1/actions/items.get", "{nope"));
  expect(res.status).toBe(422);
  expect((await res.json()).error.code).toBe("invalid");
});

test.each(Object.entries(STATUS))("a %s error maps to HTTP %i with code, message and details", async (code, status) => {
  const { handler } = setup(async () => {
    throw new TuesdayError(code as TuesdayError["code"], "It went wrong", { field: "x" });
  });
  const res = await handler(post("/api/v1/actions/items.get", "{}"));
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error: { code, message: "It went wrong", details: { field: "x" } } });
});

test("the documented statuses are used", () => {
  expect(STATUS).toEqual({ not_found: 404, forbidden: 403, invalid: 422, conflict: 409, ai_key_missing: 400, ai_failed: 502, unavailable: 502, rate_limited: 429, plan_required: 402 });
});

test("unexpected errors are 500 without internals", async () => {
  const { handler } = setup(async () => {
    throw new Error("connection string leaked");
  });
  const res = await handler(post("/api/v1/actions/items.get", "{}"));
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("leaked");
});

test("wrong methods and unknown routes", async () => {
  const { handler } = setup();
  expect((await handler(new Request("http://localhost:3000/api/v1/actions/items.get"))).status).toBe(405);
  expect((await handler(post("/api/v1/actions"))).status).toBe(405);
  expect((await handler(new Request("http://localhost:3000/api/v1/other"))).status).toBe(404);
});
