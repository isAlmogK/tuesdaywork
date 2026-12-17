import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import { createAuth } from "../src/auth/auth.ts";
import { oauthConsent } from "../src/db/schema/auth.ts";
import { db, insertAccount } from "./helpers.ts";

export const BASE = "http://localhost:3000";
export const RESOURCE = `${BASE}/mcp`;
export const REDIRECT = "http://127.0.0.1:8976/callback";
let lastMagicLink = "";
export const auth = createAuth(db, { baseURL: BASE, sendMagicLink: async (_email, url) => { lastMagicLink = url; } });

export const bearer = (token: string) => new Headers({ authorization: `Bearer ${token}` });

/** Signs in by magic link (a new user unless email belongs to an existing one) and returns the session cookie. */
export async function signIn(email = `${randomUUID()}@test.local`): Promise<string> {
  await auth.api.signInMagicLink({ body: { email, name: "OAuth User" }, headers: new Headers() });
  const res = await auth.handler(new Request(lastMagicLink));
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

export async function chooseNewAccount(cookie: string): Promise<string> {
  const headers = new Headers({ cookie });
  const org = await auth.api.createOrganization({ headers, body: { name: "OAuth Co", slug: randomUUID() } });
  await auth.api.setActiveOrganization({ headers, body: { organizationId: org!.id } });
  return org!.id;
}

export async function registerClient(name = "Test MCP client"): Promise<string> {
  const res = await auth.handler(new Request(`${BASE}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", application_type: "native" }),
  }));
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

export async function authorize(cookie: string, clientId: string) {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope: "openid offline_access", state: "s1",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: RESOURCE,
  });
  const res = await auth.handler(new Request(`${BASE}/api/auth/oauth2/authorize?${query}`, { headers: { cookie } }));
  return { verifier, next: new URL(res.headers.get("location")!, BASE) };
}

export async function consentAndExchange(cookie: string, clientId: string, verifier: string, consentPage: URL) {
  const consent = await auth.handler(new Request(`${BASE}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: BASE },
    body: JSON.stringify({ accept: true, oauth_query: consentPage.search.slice(1) }),
  }));
  const code = new URL(((await consent.json()) as { url: string }).url).searchParams.get("code")!;
  const token = await auth.handler(new Request(`${BASE}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }),
  }));
  const body = (await token.json()) as { access_token: string; refresh_token?: string };
  return { accessToken: body.access_token, refreshToken: body.refresh_token ?? null };
}

/** Exchanges a refresh token; returns the HTTP status so tests can check a revoked one is refused. */
export async function refresh(clientId: string, refreshToken: string): Promise<number> {
  const res = await auth.handler(new Request(`${BASE}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, resource: RESOURCE }),
  }));
  return res.status;
}

export interface ConnectedTestApp {
  cookie: string; accountId: string; userId: string; clientId: string; accessToken: string; refreshToken: string | null;
  /** Teams the user owns besides accountId, created before connecting. */
  otherAccountIds: string[];
}

/**
 * Runs the whole OAuth flow: sign in, pick the account, register an app, consent, exchange the code.
 * Pass email and accountId to connect as an existing member (test helpers' users have `${userId}@test.local`).
 */
export async function connectApp(opts: { email?: string; accountId?: string; clientName?: string; extraTeams?: number } = {}): Promise<ConnectedTestApp> {
  const cookie = await signIn(opts.email);
  let accountId = opts.accountId;
  if (accountId) await auth.api.setActiveOrganization({ headers: new Headers({ cookie }), body: { organizationId: accountId } });
  else accountId = await chooseNewAccount(cookie);
  const userId = (await auth.api.getSession({ headers: new Headers({ cookie }) }))!.user.id;
  const otherAccountIds: string[] = [];
  for (let i = 0; i < (opts.extraTeams ?? 0); i++) otherAccountIds.push(await insertAccount(userId));
  const clientId = await registerClient(opts.clientName);
  const { verifier, next } = await authorize(cookie, clientId);
  expect(next.pathname).toBe("/oauth/consent");
  const { accessToken, refreshToken } = await consentAndExchange(cookie, clientId, verifier, next);
  return { cookie, accountId, userId, clientId, accessToken, refreshToken, otherAccountIds };
}

/** Copies the app's consent for its home team to another team, as Approve does (Task 2). */
export async function grantTeam(app: ConnectedTestApp, accountId: string): Promise<void> {
  const [home] = await db.select().from(oauthConsent)
    .where(and(eq(oauthConsent.clientId, app.clientId), eq(oauthConsent.userId, app.userId), eq(oauthConsent.referenceId, app.accountId)));
  await db.insert(oauthConsent).values({ ...home!, id: randomUUID(), referenceId: accountId });
}
