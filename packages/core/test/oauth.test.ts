import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { and, eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { bearerIdentity } from "../src/auth/bearer.ts";
import { mcpUnauthorized } from "../src/auth/oauth.ts";
import { member, oauthConsent, oauthRefreshToken } from "../src/db/schema/auth.ts";
import { oauthAppUsage } from "../src/db/schema/connections.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { createTestAccount, db } from "./helpers.ts";
import { auth, authorize, BASE, bearer, chooseNewAccount, connectApp, consentAndExchange, registerClient, RESOURCE, signIn } from "./oauth-helpers.ts";

test("discovery metadata is served for MCP clients", async () => {
  const resource = await auth.handler(new Request(`${BASE}/.well-known/oauth-protected-resource/mcp`));
  expect(await resource.json()).toMatchObject({ resource: RESOURCE, authorization_servers: [`${BASE}/api/auth`] });
  const server = await oauthProviderAuthServerMetadata(auth)(new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`));
  expect(await server.json()).toMatchObject({
    issuer: `${BASE}/api/auth`,
    registration_endpoint: `${BASE}/api/auth/oauth2/register`,
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
  });
});

test("MCP clients that register a loopback callback without application_type are accepted as native", async () => {
  // Claude Code and other local MCP clients register http://localhost:<port>/callback and omit application_type.
  const res = await auth.handler(new Request(`${BASE}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Local MCP client", redirect_uris: ["http://localhost:8976/callback"], token_endpoint_auth_method: "none" }),
  }));
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({ application_type: "native" });
});

test("authorizing with no team at all sends the user to the account picker", async () => {
  const cookie = await signIn();
  const { next } = await authorize(cookie, await registerClient());
  expect(next.pathname).toBe("/oauth/account");
});

test("an OAuth access token is bound to the user and the account active at consent", async () => {
  const cookie = await signIn();
  const accountId = await chooseNewAccount(cookie);
  const userId = (await auth.api.getSession({ headers: new Headers({ cookie }) }))!.user.id;
  const clientId = await registerClient();
  const { verifier, next } = await authorize(cookie, clientId);
  expect(next.pathname).toBe("/oauth/consent");
  const { accessToken } = await consentAndExchange(cookie, clientId, verifier, next);

  expect(await bearerIdentity(auth, db, bearer(accessToken))).toEqual({ userId, accountId, role: "admin" });

  await db.delete(member).where(and(eq(member.organizationId, accountId), eq(member.userId, userId)));
  expect(await bearerIdentity(auth, db, bearer(accessToken))).toBeNull();
});

test("personal tokens work as Bearer tokens; anything else doesn't", async () => {
  const a = (await createTestAccount()).via("ui");
  const { token } = await a.call("tokens.create", { name: "cli" });
  expect(await bearerIdentity(auth, db, bearer(token))).toEqual({ userId: a.userId, accountId: a.accountId, role: "admin" });
  expect(await bearerIdentity(auth, db, bearer("not-a-real-token"))).toBeNull();
  expect(await bearerIdentity(auth, db, new Headers())).toBeNull();
});

test("unauthenticated MCP requests are pointed at the protected resource metadata", () => {
  const res = mcpUnauthorized(auth);
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`);
});

test("tuesday_app cannot read OAuth secrets", async () => {
  const a = await createTestAccount();
  const denied = { cause: { message: expect.stringMatching(/permission denied/) } };
  await expect(withAccount(db, a.accountId, (tx) => tx.execute(sql`select * from oauth_access_token`))).rejects.toMatchObject(denied);
  await expect(withAccount(db, a.accountId, (tx) => tx.execute(sql`select * from jwks`))).rejects.toMatchObject(denied);
});

test("tuesday_app sees only its own account's consents, and never token values", async () => {
  const a = await connectApp();
  const b = await connectApp();
  const consents = await withAccount(db, a.accountId, (tx) => tx.select({ clientId: oauthConsent.clientId }).from(oauthConsent));
  expect(consents).toEqual([{ clientId: a.clientId }]);
  expect(consents).not.toContainEqual({ clientId: b.clientId });
  // Reading the id and revoked columns is allowed (disconnect needs them); the token value is not.
  await withAccount(db, a.accountId, (tx) =>
    tx.select({ id: oauthRefreshToken.id, revoked: oauthRefreshToken.revoked }).from(oauthRefreshToken));
  const denied = { cause: { message: expect.stringMatching(/permission denied/) } };
  await expect(withAccount(db, a.accountId, (tx) => tx.execute(sql`select token from oauth_refresh_token`))).rejects.toMatchObject(denied);
  await expect(withAccount(db, a.accountId, (tx) => tx.execute(sql`select client_secret from oauth_client`))).rejects.toMatchObject(denied);
});

test("oauth_app_usage is a tenant table", async () => {
  const a = await createTestAccount();
  const rows = await withAccount(db, a.accountId, (tx) => tx.execute(sql`select * from oauth_app_usage`));
  expect(rows.rows).toEqual([]);
});

test("an OAuth token stops working as soon as its consent is deleted", async () => {
  const app = await connectApp();
  expect(await bearerIdentity(auth, db, bearer(app.accessToken))).not.toBeNull();
  await db.delete(oauthConsent).where(and(eq(oauthConsent.clientId, app.clientId), eq(oauthConsent.userId, app.userId)));
  expect(await bearerIdentity(auth, db, bearer(app.accessToken))).toBeNull();
});

test("the first OAuth call records the app's use; later calls move last_used_at at most once a minute", async () => {
  const app = await connectApp();
  const usage = () => db.select().from(oauthAppUsage)
    .where(and(eq(oauthAppUsage.accountId, app.accountId), eq(oauthAppUsage.userId, app.userId), eq(oauthAppUsage.clientId, app.clientId)));
  expect(await usage()).toEqual([]);

  await bearerIdentity(auth, db, bearer(app.accessToken));
  const [first] = await usage();
  expect(first).toBeDefined();

  const recent = new Date(Date.now() - 30_000);
  await db.update(oauthAppUsage).set({ lastUsedAt: recent }).where(eq(oauthAppUsage.clientId, app.clientId));
  await bearerIdentity(auth, db, bearer(app.accessToken));
  expect((await usage())[0]!.lastUsedAt.getTime()).toBe(recent.getTime());

  const old = new Date(Date.now() - 120_000);
  await db.update(oauthAppUsage).set({ lastUsedAt: old }).where(eq(oauthAppUsage.clientId, app.clientId));
  await bearerIdentity(auth, db, bearer(app.accessToken));
  const [after] = await usage();
  expect(after!.lastUsedAt.getTime()).toBeGreaterThan(old.getTime());
  expect(after!.firstUsedAt.getTime()).toBe(first!.firstUsedAt.getTime());
});
