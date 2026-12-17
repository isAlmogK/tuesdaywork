import { createHmac } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;
/** One POST. lookup is the guarded resolver: the transport must connect only through it (node:https does). maxBody: read this many bytes of the answer. */
export interface WebhookRequest { url: URL; headers: Record<string, string>; body: string; signal: AbortSignal; lookup: LookupFunction; maxBody?: number }
export type WebhookTransport = (req: WebhookRequest) => Promise<{ status: number; body?: string }>;
export interface WebhookDeps { transport: WebhookTransport; lookup: LookupFn; allowPrivate: boolean; timeoutMs: number }
export const WEBHOOK_TIMEOUT_MS = 10_000;

/** retryable: network errors, timeouts, addresses that don't resolve to a public one, 5xx, 408, 425 and 429. */
export class WebhookError extends Error {
  constructor(message: string, public retryable: boolean) {
    super(message);
    this.name = "WebhookError";
  }
}

/** Thrown by the guarded lookup. detail (the address or DNS error) is logged on the server only, never shown in a run. */
class AddressRefused extends Error {
  constructor(public host: string, public detail: string) {
    super(`${host} refused`);
    this.name = "AddressRefused";
  }
}

export function webhookDepsFromEnv(env: Record<string, string | undefined> = process.env): WebhookDeps {
  return {
    transport: httpsTransport,
    lookup: (hostname) => dnsLookup(hostname, { all: true }),
    allowPrivate: env.TUESDAY_WEBHOOK_ALLOW_PRIVATE === "1",
    timeoutMs: WEBHOOK_TIMEOUT_MS,
  };
}

/** node:https with the guarded lookup, a fresh connection per call (no pooled sockets) and no redirects. */
export const httpsTransport: WebhookTransport = (req) => new Promise((resolve, reject) => {
  const outgoing = httpsRequest(req.url, {
    method: "POST",
    agent: false,
    lookup: req.lookup,
    signal: req.signal,
    headers: { ...req.headers, "Content-Length": String(Buffer.byteLength(req.body)) },
  }, (res) => {
    const status = res.statusCode ?? 0;
    const max = req.maxBody ?? 0;
    if (max <= 0) {
      resolve({ status });
      res.destroy();
      return;
    }
    // Read at most maxBody bytes, then stop listening: a huge answer can't fill memory.
    const chunks: Buffer[] = [];
    let size = 0;
    const done = () => resolve({ status, body: Buffer.concat(chunks).subarray(0, max).toString("utf8") });
    res.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= max) {
        done();
        res.destroy();
      }
    });
    res.on("end", done);
    res.on("error", reject);
  });
  outgoing.on("error", reject);
  outgoing.end(req.body);
});

/** The X-Tuesday-Signature value: HMAC-SHA256 of the exact body with the rule's secret, as hex. */
export function signBody(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

// Private, loopback, link-local, carrier-grade NAT, benchmark, multicast and reserved ranges.
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
// Unspecified and loopback, unique local, link-local, multicast, and local-use NAT64 (RFC 8215).
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b:1::", 48]] as const) blocked.addSubnet(net, prefix, "ipv6");

/** The eight 16-bit groups of a valid IPv6 address (a trailing dotted IPv4 part allowed), or null. */
function ipv6Groups(address: string): number[] | null {
  let s = address.toLowerCase();
  const dotted = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number) as [number, number, number, number];
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === "" ? [] : part.split(":").map((g) => Number.parseInt(g, 16)));
  const head = parse(halves[0]!);
  const tail = halves.length === 2 ? parse(halves[1]!) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null;
  const groups = [...head, ...new Array<number>(halves.length === 2 ? fill : 0).fill(0), ...tail];
  return groups.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff) ? null : groups;
}

const ipv4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** IPv4 addresses inside IPv6 transition forms: mapped and compatible (::/96), NAT64, 6to4, and Teredo's server and client. */
function embeddedIPv4(g: number[]): string[] {
  const out: string[] = [];
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) out.push(ipv4(g[6]!, g[7]!));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) out.push(ipv4(g[6]!, g[7]!));
  if (g[0] === 0x2002) out.push(ipv4(g[1]!, g[2]!));
  if (g[0] === 0x2001 && g[1] === 0) out.push(ipv4(g[2]!, g[3]!), ipv4(g[6]! ^ 0xffff, g[7]! ^ 0xffff));
  return out;
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family !== 6 || address.includes("%")) return true;
  if (blocked.check(address, "ipv6")) return true;
  const groups = ipv6Groups(address);
  return !groups || embeddedIPv4(groups).some((v4) => blocked.check(v4, "ipv4"));
}

const familyNumber = (family: unknown) => (family === "IPv4" ? 4 : family === "IPv6" ? 6 : typeof family === "number" ? family : 0);

/**
 * The resolver the connection uses: it looks the name up once (within the call's timeout), refuses a private, loopback
 * or link-local answer unless allowPrivate, and hands the socket only the addresses it checked. Checking here, at
 * connect time, closes the DNS-rebinding gap of a separate check before connecting.
 */
function guardedLookup(deps: WebhookDeps, signal: AbortSignal): LookupFunction {
  const resolve = async (hostname: string, family: number): Promise<LookupAddress[]> => {
    let found: { address: string; family: number }[];
    try {
      found = await new Promise((ok, fail) => {
        if (signal.aborted) return fail(signal.reason);
        signal.addEventListener("abort", () => fail(signal.reason), { once: true });
        deps.lookup(hostname).then(ok, fail);
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new AddressRefused(hostname, `lookup failed: ${(err as { code?: string }).code ?? String(err)}`);
    }
    const usable = found.filter((a) => isIP(a.address) !== 0 && (family === 0 || a.family === family));
    if (usable.length === 0) throw new AddressRefused(hostname, "no usable addresses");
    if (!deps.allowPrivate) {
      const bad = usable.find((a) => isPrivateAddress(a.address));
      if (bad) throw new AddressRefused(hostname, `private address ${bad.address}`);
    }
    return usable.map((a) => ({ address: a.address, family: isIP(a.address) }));
  };
  return (hostname, options, callback) => {
    resolve(hostname, familyNumber(options.family)).then(
      (addresses) => (options.all ? callback(null, addresses) : callback(null, addresses[0]!.address, addresses[0]!.family)),
      (err: NodeJS.ErrnoException) => callback(err, "", 0),
    );
  };
}

const RETRYABLE_STATUSES = new Set([408, 425, 429]);

/**
 * POSTs the body as JSON with X-Tuesday-Signature. HTTPS only, no credentials in the URL, redirects not followed, and
 * one 10-second limit for the lookup, connection and answer. The address is checked as the connection resolves it
 * (guardedLookup); a private one is refused unless allowPrivate (TUESDAY_WEBHOOK_ALLOW_PRIVATE=1). A refused address
 * and a name that doesn't resolve read the same in the run, so the run history doesn't reveal internal DNS.
 */
export async function postWebhook(deps: WebhookDeps, input: { url: string; secret: string; body: unknown }): Promise<{ status: number }> {
  const res = await send(deps, input);
  if (res.status >= 200 && res.status < 300) return { status: res.status };
  throw new WebhookError(`${res.host} answered ${res.status}`, res.status >= 500 || RETRYABLE_STATUSES.has(res.status));
}

/** Like postWebhook, for a caller that reads the answer: any status that isn't worth a retry comes back with up to maxBody bytes. */
export async function postForAnswer(deps: WebhookDeps, input: { url: string; secret: string; body: unknown; maxBody: number }): Promise<{ status: number; body: string }> {
  const res = await send(deps, input);
  if (res.status >= 500 || RETRYABLE_STATUSES.has(res.status)) throw new WebhookError(`${res.host} answered ${res.status}`, true);
  return { status: res.status, body: res.body };
}

/** The guarded, signed POST that postWebhook and postForAnswer share. */
async function send(deps: WebhookDeps, input: { url: string; secret: string; body: unknown; maxBody?: number }): Promise<{ status: number; body: string; host: string }> {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new WebhookError(`Not a valid URL: ${input.url}`, false);
  }
  if (url.protocol !== "https:") throw new WebhookError("Webhooks must use https://", false);
  if (url.username || url.password) throw new WebhookError("Webhook URLs can't include a user name or password", false);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const refused = `${host} doesn't resolve to a public address. Self-hosters can allow private addresses with TUESDAY_WEBHOOK_ALLOW_PRIVATE=1.`;
  // A literal IP is never looked up, so it is checked here. Its own address is no secret, and it can't change: no retry.
  if (isIP(host) && !deps.allowPrivate && isPrivateAddress(host)) throw new WebhookError(refused, false);
  const body = JSON.stringify(input.body);
  const signal = AbortSignal.timeout(deps.timeoutMs);
  let res: { status: number; body?: string };
  try {
    res = await deps.transport({
      url,
      body,
      signal,
      lookup: guardedLookup(deps, signal),
      maxBody: input.maxBody,
      headers: { "Content-Type": "application/json", "User-Agent": "Tuesday-Webhook/1", "X-Tuesday-Signature": signBody(input.secret, body) },
    });
  } catch (err) {
    if (err instanceof AddressRefused) {
      console.warn("[tuesday] webhook address refused", { host: err.host, detail: err.detail });
      throw new WebhookError(refused, true);
    }
    if (signal.aborted) throw new WebhookError(`${host} didn't answer within ${deps.timeoutMs / 1000} seconds`, true);
    const code = (err as { code?: unknown }).code;
    throw new WebhookError(`Couldn't reach ${host}${typeof code === "string" ? ` (${code})` : `: ${err instanceof Error ? err.message : String(err)}`}`, true);
  }
  return { status: res.status, body: res.body ?? "", host };
}
