import { expect, test } from "vitest";
import { seedTestLead, TEST_INSTANTLY_KEY, testLookupFetch } from "./test-lookup";

const LEADS = "https://api.instantly.ai/api/v2/leads/list";
const post = (key: string, body: unknown) =>
  testLookupFetch(LEADS, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: new AbortController().signal });

test("the test Instantly answers for seeded leads by address, and only to its own key", async () => {
  seedTestLead({ email: "Dana@Acme.test", company_name: "Acme Kennels" });
  const found = await post(TEST_INSTANTLY_KEY, { contacts: ["dana@acme.test"], limit: 10 });
  expect(found.status).toBe(200);
  const { items } = (await found.json()) as { items: Record<string, unknown>[] };
  expect(items).toMatchObject([{ email: "Dana@Acme.test", company_name: "Acme Kennels" }]);
  // Instantly has seen the reply, so a rule doesn't wait for a label.
  expect(Date.parse(String(items[0]!.timestamp_last_reply))).toBeGreaterThan(Date.now());
  expect(await (await post(TEST_INSTANTLY_KEY, { contacts: ["nobody@else.test"] })).json()).toEqual({ items: [] });
  expect((await post(TEST_INSTANTLY_KEY, { limit: 1 })).status).toBe(200);
  expect((await post("wrong", { limit: 1 })).status).toBe(401);
});
