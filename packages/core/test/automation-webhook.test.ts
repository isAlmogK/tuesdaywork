import { createHmac } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import { expect, test, vi } from "vitest";
import {
  httpsTransport, isPrivateAddress, type LookupFn, postForAnswer, postWebhook, signBody, type WebhookDeps, WebhookError, type WebhookTransport,
} from "../src/automations/webhook.ts";

const REFUSED = "doesn't resolve to a public address";

/** What a socket does when it connects: resolve the name through the request's lookup. */
const connectVia = (lookup: LookupFunction, hostname: string) => new Promise<string>((resolve, reject) => {
  lookup(hostname, { all: true }, (err, addresses) => (err ? reject(err) : resolve((addresses as LookupAddress[])[0]!.address)));
});

const sent: { url: string; headers: Record<string, string>; body: string; connectedTo: string }[] = [];
const answer = (status: number): WebhookTransport => async (req) => {
  const connectedTo = isIP(req.url.hostname) ? req.url.hostname : await connectVia(req.lookup, req.url.hostname);
  sent.push({ url: String(req.url), headers: req.headers, body: req.body, connectedTo });
  return { status };
};
const lookupTo = (...addresses: string[]): LookupFn => async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
const deps = (over: Partial<WebhookDeps> = {}): WebhookDeps => ({ transport: answer(200), lookup: lookupTo("93.184.216.34"), allowPrivate: false, timeoutMs: 50, ...over });
const post = (d: WebhookDeps, url = "https://hooks.example.com/t") => postWebhook(d, { url, secret: "s3cret", body: { hello: "world" } });

test("posts the JSON body signed with the rule's secret", async () => {
  sent.length = 0;
  expect(await post(deps())).toEqual({ status: 200 });
  const { url, headers, body } = sent[0]!;
  expect(url).toBe("https://hooks.example.com/t");
  expect(body).toBe('{"hello":"world"}');
  expect(headers["Content-Type"]).toBe("application/json");
  expect(headers["X-Tuesday-Signature"]).toBe(`sha256=${createHmac("sha256", "s3cret").update('{"hello":"world"}').digest("hex")}`);
  expect(signBody("s3cret", '{"hello":"world"}')).toBe(headers["X-Tuesday-Signature"]);
});

test("only https, no user name or password, and never a private, loopback or link-local address unless allowed", async () => {
  await expect(post(deps(), "http://hooks.example.com/t")).rejects.toMatchObject({ retryable: false, message: "Webhooks must use https://" });
  await expect(post(deps(), "https://user:pass@hooks.example.com/t")).rejects.toMatchObject({ retryable: false, message: expect.stringContaining("user name or password") });
  for (const address of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "192.168.1.10", "172.16.0.1", "::1", "fe80::1", "fd00::1", "::ffff:192.168.1.1"]) {
    await expect(post(deps({ lookup: lookupTo("93.184.216.34", address) })), address)
      .rejects.toMatchObject({ message: `hooks.example.com ${REFUSED}. Self-hosters can allow private addresses with TUESDAY_WEBHOOK_ALLOW_PRIVATE=1.` });
  }
  await expect(post(deps(), "https://127.0.0.1/hook")).rejects.toMatchObject({ retryable: false, message: expect.stringContaining(REFUSED) });
  await expect(post(deps(), "https://[::ffff:127.0.0.1]/hook")).rejects.toMatchObject({ retryable: false, message: expect.stringContaining(REFUSED) });
  expect(await post(deps({ lookup: lookupTo("10.0.0.5"), allowPrivate: true }))).toEqual({ status: 200 });
});

test("the address is checked when the connection resolves the name, and the connection gets only that address", async () => {
  sent.length = 0;
  // A rebinding DNS answers a public address once, then an internal one: only one lookup happens, at connect time.
  const answers = ["93.184.216.34", "169.254.169.254"];
  const rebinding = vi.fn<LookupFn>(async () => [{ address: answers.shift()!, family: 4 }]);
  expect(await post(deps({ lookup: rebinding }))).toEqual({ status: 200 });
  expect(rebinding).toHaveBeenCalledTimes(1);
  expect(sent[0]!.connectedTo).toBe("93.184.216.34");
  const internalFirst = vi.fn<LookupFn>(lookupTo("169.254.169.254"));
  await expect(post(deps({ lookup: internalFirst }))).rejects.toMatchObject({ message: expect.stringContaining(REFUSED) });
  expect(sent).toHaveLength(1);
});

test("a refused address and a name that doesn't resolve give the same message, with no addresses in it", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const noDns: LookupFn = async () => { throw Object.assign(new Error("getaddrinfo ENOTFOUND intranet.corp"), { code: "ENOTFOUND" }); };
  const refused = await post(deps({ lookup: lookupTo("10.0.0.5") })).catch((err: unknown) => err);
  const unknown = await post(deps({ lookup: noDns })).catch((err: unknown) => err);
  expect(refused).toBeInstanceOf(WebhookError);
  expect(unknown).toBeInstanceOf(WebhookError);
  expect((refused as WebhookError).message).toBe((unknown as WebhookError).message);
  expect((refused as WebhookError).retryable).toBe((unknown as WebhookError).retryable);
  expect((refused as WebhookError).message).not.toMatch(/10\.0\.0\.5|ENOTFOUND/);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test("the real HTTPS transport resolves through the guarded lookup, so a private answer never connects", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const lookup = vi.fn<LookupFn>(lookupTo("10.0.0.5"));
  await expect(post(deps({ transport: httpsTransport, lookup, timeoutMs: 2000 }))).rejects.toMatchObject({ message: expect.stringContaining(REFUSED) });
  expect(lookup).toHaveBeenCalledWith("hooks.example.com");
  warn.mockRestore();
});

test("the timeout covers the DNS lookup", async () => {
  const hangingDns: LookupFn = () => new Promise(() => undefined);
  const started = Date.now();
  await expect(post(deps({ transport: httpsTransport, lookup: hangingDns, timeoutMs: 50 })))
    .rejects.toMatchObject({ retryable: true, message: "hooks.example.com didn't answer within 0.05 seconds" });
  expect(Date.now() - started).toBeLessThan(1000);
});

test("5xx, 408, 425 and 429 answers, timeouts and network errors can retry; other answers can't", async () => {
  for (const status of [503, 500, 408, 425, 429]) {
    await expect(post(deps({ transport: answer(status) }))).rejects.toMatchObject({ retryable: true, message: `hooks.example.com answered ${status}` });
  }
  await expect(post(deps({ transport: answer(404) }))).rejects.toMatchObject({ retryable: false, message: "hooks.example.com answered 404" });
  await expect(post(deps({ transport: answer(302) }))).rejects.toMatchObject({ retryable: false });
  const down: WebhookTransport = async () => { throw Object.assign(new Error("connect ECONNREFUSED 93.184.216.34:443"), { code: "ECONNREFUSED" }); };
  await expect(post(deps({ transport: down }))).rejects.toMatchObject({ retryable: true, message: "Couldn't reach hooks.example.com (ECONNREFUSED)" });
  const hanging: WebhookTransport = (req) => new Promise((_resolve, reject) => {
    req.signal.addEventListener("abort", () => reject(req.signal.reason));
  });
  await expect(post(deps({ transport: hanging }))).rejects.toMatchObject({ retryable: true, message: expect.stringContaining("didn't answer within") });
});

test("isPrivateAddress", () => {
  expect(["8.8.8.8", "93.184.216.34", "2606:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"].map(isPrivateAddress))
    .toEqual([false, false, false, false, false, false]);
  expect(["0.0.0.0", "100.64.0.1", "224.0.0.1", "::", "not-an-ip", "fe80::1%en0"].map(isPrivateAddress)).toEqual([true, true, true, true, true, true]);
  // IPv6 forms that carry an IPv4 address: mapped, compatible, NAT64, 6to4 and Teredo (server, and client XOR ffff:ffff).
  const transition = ["::ffff:7f00:1", "::ffff:10.0.0.1", "::10.0.0.1", "::a9fe:a9fe", "64:ff9b::a9fe:a9fe", "64:ff9b::10.1.2.3", "64:ff9b:1::1",
    "2002:a00:1::1", "2002:c0a8:101::", "2001:0:a00:1::1", "2001:0:808:808::f5ff:fffe"];
  expect(transition.map((a) => [a, isPrivateAddress(a)])).toEqual(transition.map((a) => [a, true]));
});

test("postForAnswer signs like a webhook, asks for the body and hands back 404 as an answer", async () => {
  const seen: { maxBody?: number; signature?: string }[] = [];
  const d = deps({
    transport: async (req) => {
      seen.push({ maxBody: req.maxBody, signature: req.headers["X-Tuesday-Signature"] });
      return { status: 404, body: "" };
    },
    timeoutMs: 1000,
  });
  const res = await postForAnswer(d, { url: "https://crm.example.com/lookup", secret: "s3", body: { email: "dana@acme.test" }, maxBody: 65_536 });
  expect(res).toEqual({ status: 404, body: "" });
  expect(seen[0]!.maxBody).toBe(65_536);
  expect(seen[0]!.signature).toBe(signBody("s3", JSON.stringify({ email: "dana@acme.test" })));
  await expect(postForAnswer({ ...d, transport: async () => ({ status: 503 }) }, { url: "https://crm.example.com/lookup", secret: "s3", body: {}, maxBody: 10 }))
    .rejects.toMatchObject({ retryable: true });
  await expect(postForAnswer(d, { url: "http://crm.example.com/lookup", secret: "s3", body: {}, maxBody: 10 })).rejects.toThrow("https://");
});
