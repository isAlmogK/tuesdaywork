import type { WebhookDeps } from "../src/automations/webhook.ts";
import type { FetchLike, LookupRuntime } from "../src/lookup/types.ts";
import { TEST_SECRET } from "./secret.ts";

export const GOOD_KEY = "test-instantly-key";
export type InstantlyLead = Record<string, unknown> & { email: string };

/** An in-memory Instantly (leads by address, campaign names by id) and an in-memory custom URL. */
export const fakeLookup = {
  leads: new Map<string, InstantlyLead[]>(),
  campaigns: new Map<string, string>(),
  accounts: new Map<string, Record<string, unknown>>(),   // Instantly's sending accounts by address
  status: null as number | null,                 // every Instantly call answers this status
  calls: [] as { url: string; body: unknown }[],
  urlAnswer: null as { status: number; body: string } | null,
  urlCalls: [] as { url: string; headers: Record<string, string>; body: string }[],
  reset() {
    this.leads = new Map(); this.campaigns = new Map(); this.accounts = new Map(); this.status = null; this.calls = []; this.urlAnswer = null; this.urlCalls = [];
  },
};

const answer = (status: number, body: unknown) => ({ status, json: async () => body });

const fetchFake: FetchLike = async (url, init) => {
  const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  fakeLookup.calls.push({ url, body });
  if (fakeLookup.status !== null) return answer(fakeLookup.status, {});
  if (init.headers.Authorization !== `Bearer ${GOOD_KEY}`) return answer(401, {});
  if (url.endsWith("/leads/list")) {
    const contacts = (body?.contacts as string[] | undefined) ?? [];
    return answer(200, { items: contacts.flatMap((c) => fakeLookup.leads.get(c.toLowerCase()) ?? []) });
  }
  const campaign = /\/campaigns\/([^/]+)$/.exec(url);
  if (campaign) {
    const name = fakeLookup.campaigns.get(campaign[1]!);
    return name ? answer(200, { id: campaign[1], name }) : answer(404, {});
  }
  const account = /\/accounts\/([^/]+)$/.exec(url);
  if (account) {
    const found = fakeLookup.accounts.get(decodeURIComponent(account[1]!).toLowerCase());
    return found ? answer(200, found) : answer(404, {});
  }
  return answer(404, {});
};

const webhook: WebhookDeps = {
  transport: async (req) => {
    fakeLookup.urlCalls.push({ url: req.url.href, headers: req.headers, body: req.body });
    return fakeLookup.urlAnswer ?? { status: 404, body: "" };
  },
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
  allowPrivate: false,
  timeoutMs: 1000,
};

export const testLookups: LookupRuntime = { secret: TEST_SECRET, fetch: fetchFake, webhook };
