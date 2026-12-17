import type { Interest } from "../automation-text.ts";
import { cleanResult, type FetchLike, LOOKUP_TIMEOUT_MS, LookupRefused, type LookupResult, LookupTrouble, NOT_FOUND } from "./types.ts";

const BASE = "https://api.instantly.ai/api/v2";
export const KEY_REFUSED = "Instantly didn't accept the key";

type Lead = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Instantly's interest label as Tuesday's. The numbers are Instantly's (its connector lists them): 1 interested,
 * -1 not interested, 2 meeting booked, 3 meeting completed, 4 won, 0 out of office, -2 wrong person, -3 lost,
 * -4 no show; any other number is a custom label. A lead with no label that unsubscribed (status -2) says so.
 */
export function interestOf(lead: Lead): Interest | "" {
  const label = lead.lt_interest_status;
  if (typeof label !== "number") return lead.status === -2 ? "unsubscribed" : "";
  switch (label) {
    case 1: return "interested";
    case -1: case -3: return "not_interested";
    case 2: case 3: return "meeting_booked";
    case 0: return "out_of_office";
    case -2: return "wrong_person";
    default: return "other";
  }
}

async function call(fetch: FetchLike, key: string, method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
  } catch (err) {
    throw new LookupTrouble(`Couldn't reach Instantly: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status === 401 || res.status === 403) throw new LookupRefused(KEY_REFUSED);
  if (res.status === 402) throw new LookupRefused(`${KEY_REFUSED}: the workspace has no active paid plan`);
  if (res.status === 429 || res.status >= 500) throw new LookupTrouble(`Instantly answered ${res.status}`);
  return { status: res.status, data: res.status === 200 ? await res.json().catch(() => null) : null };
}

/** One small request that fails the way a lookup would: used when a key is saved. */
export async function instantlyVerify(fetch: FetchLike, key: string): Promise<void> {
  const res = await call(fetch, key, "POST", "/leads/list", { limit: 1 });
  if (res.status !== 200) throw new LookupTrouble(`Instantly answered ${res.status}`);
}

// The lead's own columns Tuesday already maps; everything else in payload becomes a field.
const MAPPED = new Set(["firstname", "lastname", "companyname", "jobtitle", "website", "phone", "linkedin", "email"]);

/** The lead with this address: the one that replied last when several campaigns hold it. Needs leads:read (campaigns:read for the campaign's name). */
export async function instantlyLookup(fetch: FetchLike, key: string, email: string): Promise<LookupResult> {
  const address = email.trim().toLowerCase();
  const res = await call(fetch, key, "POST", "/leads/list", { contacts: [address], limit: 10 });
  const items = ((res.data as { items?: unknown } | null)?.items ?? []) as Lead[];
  const leads = (Array.isArray(items) ? items : []).filter((l) => str(l.email).toLowerCase() === address);
  if (leads.length === 0) return NOT_FOUND;
  const lead = [...leads].sort((a, b) => str(b.timestamp_last_reply).localeCompare(str(a.timestamp_last_reply)))[0]!;
  const payload = (typeof lead.payload === "object" && lead.payload !== null ? lead.payload : {}) as Record<string, unknown>;
  const own = (name: string) => Object.entries(payload).find(([k]) => k.toLowerCase() === name)?.[1];

  let campaign = str(lead.campaign);
  if (campaign) {
    // The name needs campaigns:read. Without it (or if the campaign is gone) the id still tells campaigns apart.
    const named = await call(fetch, key, "GET", `/campaigns/${encodeURIComponent(campaign)}`).catch((err) => {
      if (err instanceof LookupRefused) return null;
      throw err;
    });
    campaign = str((named?.data as { name?: unknown } | null)?.name) || campaign;
  }
  const fields: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(payload)) if (!MAPPED.has(name.toLowerCase())) fields[name] = value;

  const result = cleanResult({
    firstName: lead.first_name ?? own("firstname"), lastName: lead.last_name ?? own("lastname"),
    company: lead.company_name ?? own("companyname"), title: lead.job_title ?? own("jobtitle"),
    website: lead.website ?? own("website") ?? lead.company_domain, phone: lead.phone ?? own("phone"),
    linkedin: own("linkedin"), campaign, fields,
  });
  return { ...result, interest: interestOf(lead), repliedAt: str(lead.timestamp_last_reply) };
}

/**
 * The tag Instantly puts in this sending account's warm-up emails: null when Instantly doesn't know the account, "" when it
 * knows it and has no tag. Needs accounts:read.
 */
export async function instantlyWarmupTag(fetch: FetchLike, key: string, address: string): Promise<string | null> {
  const res = await call(fetch, key, "GET", `/accounts/${encodeURIComponent(address.trim().toLowerCase())}`);
  if (res.status !== 200) return null;
  const warmup = (res.data as { warmup?: unknown } | null)?.warmup;
  return typeof warmup === "object" && warmup !== null ? str((warmup as Record<string, unknown>).warmup_custom_ftag).trim() : "";
}
