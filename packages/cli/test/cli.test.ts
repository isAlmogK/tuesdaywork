import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type CliIO, main } from "../src/main.ts";

const ACTIONS = [
  { name: "items.get", description: "Get one item with its subitems.", kind: "read", role: "member", inputSchema: { type: "object", properties: { itemId: { type: "string" } }, required: ["itemId"] }, outputSchema: { type: "object" } },
];

type Reply = (url: string, init: RequestInit) => Response;
const defaultReply: Reply = (url) => (url.endsWith("/api/v1/actions") ? Response.json({ actions: ACTIONS }) : Response.json({ id: "i1", name: "Write spec" }));

async function setup(reply: Reply = defaultReply, env: NodeJS.ProcessEnv = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    fetch: (async (input: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(input), init });
      return reply(String(input), init);
    }) as typeof fetch,
    env,
    configDir: await mkdtemp(join(tmpdir(), "tuesday-cli-")),
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };
  const run = async (...argv: string[]) => {
    out.length = 0;
    err.length = 0;
    return { code: await main(argv, io), out: out.join(""), err: err.join("") };
  };
  return { io, calls, run };
}

test("login saves the URL and token readable only by the user", async () => {
  const { io, run } = await setup();
  const result = await run("login", "--url", "https://tuesday.example.com/", "--token", "tue_secret");
  expect(result.code).toBe(0);
  const path = join(io.configDir, "config.json");
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ url: "https://tuesday.example.com", token: "tue_secret" });
  expect((await stat(path)).mode & 0o777).toBe(0o600);
});

test("login warns that http:// sends the token unencrypted, except to this computer", async () => {
  const { run } = await setup();
  const remote = await run("login", "--url", "http://tuesday.example.com", "--token", "tue_secret");
  expect(remote.code).toBe(0);
  expect(remote.err).toContain("sends your token unencrypted");
  expect(remote.err).not.toContain("tue_secret");
  expect((await run("login", "--url", "http://localhost:3000", "--token", "tue_secret")).err).toBe("");
});

test("login rejects a token that isn't a personal token", async () => {
  const { run } = await setup();
  const result = await run("login", "--url", "https://tuesday.example.com", "--token", "abc");
  expect(result.code).toBe(1);
  expect(result.err).toMatch(/tue_/);
});

test("commands need a login first", async () => {
  const { run } = await setup();
  expect(await run("actions")).toMatchObject({ code: 1, err: expect.stringMatching(/Not logged in/) });
});

test("actions lists every action", async () => {
  const { run } = await setup();
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  const result = await run("actions");
  expect(result.code).toBe(0);
  expect(result.out).toMatch(/^items\.get\s+read\s+Get one item/);
});

test("an action call posts flags and --json as the input and prints the output", async () => {
  const { calls, run } = await setup();
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  const result = await run("items.update", "--itemId", "i1", "--json", '{"values":{"c1":"l1"}}', "--name=Write spec");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toEqual({ id: "i1", name: "Write spec" });
  const last = calls.at(-1)!;
  expect(last.url).toBe("https://t.example/api/v1/actions/items.update");
  expect(last.init.method).toBe("POST");
  expect(JSON.parse(String(last.init.body))).toEqual({ itemId: "i1", values: { c1: "l1" }, name: "Write spec" });
  expect(last.init.headers).toMatchObject({ authorization: "Bearer tue_x", "x-tuesday-client": "cli" });
});

test("flag values that parse as JSON are typed", async () => {
  const { calls, run } = await setup();
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  await run("activity.list", "--limit", "5", "--includeSubitems", "true");
  expect(JSON.parse(String(calls.at(-1)!.init.body))).toEqual({ limit: 5, includeSubitems: true });
});

test("action errors print the code and message and exit 1", async () => {
  const { run } = await setup(() => Response.json({ error: { code: "not_found", message: "Item not found", details: null } }, { status: 404 }));
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  expect(await run("items.get", "--itemId", "nope")).toMatchObject({ code: 1, err: "not_found: Item not found\n" });
});

test("a team whose trial ended gets plan_required, like any action error", async () => {
  const message = "This team's trial has ended. An admin can choose a plan at https://t.example/plan.";
  const { run } = await setup(() => Response.json({ error: { code: "plan_required", message, details: null } }, { status: 402 }));
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  expect(await run("items.get", "--itemId", "x")).toMatchObject({ code: 1, err: `plan_required: ${message}\n` });
});

test("a rejected token suggests logging in again", async () => {
  const { run } = await setup(() => Response.json({ error: { code: "unauthorized", message: "Send Authorization" } }, { status: 401 }));
  await run("login", "--url", "https://t.example", "--token", "tue_x");
  expect((await run("items.get", "--itemId", "x")).err).toMatch(/tuesday login/);
});

test("TUESDAY_URL and TUESDAY_TOKEN override the saved config", async () => {
  const { calls, run } = await setup(defaultReply, { TUESDAY_URL: "https://env.example", TUESDAY_TOKEN: "tue_env" });
  await run("items.get", "--itemId", "i1");
  expect(calls.at(-1)!.url).toBe("https://env.example/api/v1/actions/items.get");
  expect(calls.at(-1)!.init.headers).toMatchObject({ authorization: "Bearer tue_env" });
});

test("help and usage errors", async () => {
  const { run } = await setup(defaultReply, { TUESDAY_URL: "https://t.example", TUESDAY_TOKEN: "tue_x" });
  expect((await run("help")).out).toMatch(/tuesday login/);
  expect((await run()).code).toBe(2);
  expect((await run("frobnicate")).code).toBe(2);
  expect((await run("items.get", "stray")).err).toMatch(/Unexpected argument/);
});
