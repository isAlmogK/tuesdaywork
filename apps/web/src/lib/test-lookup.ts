import type { FetchLike } from "@tuesday/core";

// An in-memory Instantly for end-to-end tests: lib/core.ts uses it instead of fetch only when TUESDAY_E2E=1.
// On globalThis because each Next route is bundled separately but shares one process.
type Lead = Record<string, unknown> & { email: string };
interface Store { leads: Map<string, Lead[]> }
const g = globalThis as typeof globalThis & { __tuesdayLookup?: Store };
const store = (): Store => (g.__tuesdayLookup ??= { leads: new Map() });

/** The only API key the double accepts. Not a secret. */
export const TEST_INSTANTLY_KEY = "test-instantly-key";

/** A lead Instantly "knows". Its last reply is an hour ahead unless given, so a rule never waits for a label. */
export function seedTestLead(lead: Lead): void {
  store().leads.set(lead.email.toLowerCase(), [{ timestamp_last_reply: new Date(Date.now() + 3_600_000).toISOString(), ...lead }]);
}

const answer = (status: number, body: unknown) => ({ status, json: async () => body });

export const testLookupFetch: FetchLike = async (url, init) => {
  if (init.headers.Authorization !== `Bearer ${TEST_INSTANTLY_KEY}`) return answer(401, {});
  if (!url.endsWith("/leads/list")) return answer(404, {});
  const contacts = (JSON.parse(init.body ?? "{}") as { contacts?: string[] }).contacts ?? [];
  return answer(200, { items: contacts.flatMap((c) => store().leads.get(c.toLowerCase()) ?? []) });
};
